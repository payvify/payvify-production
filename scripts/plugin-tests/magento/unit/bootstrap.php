<?php
/**
 * Loads the stubs and the module, and wires the module's real classes together
 * the way Magento's object manager would (TestKit). Used by the unit tests and
 * by the e2e webhook receiver.
 */

declare(strict_types=1);

error_reporting(E_ALL);
ini_set('display_errors', '1');
set_error_handler(static function (int $severity, string $message, string $file, int $line): bool {
    // Any notice or deprecation in the module is a failure.
    throw new ErrorException($message, 0, $severity, $file, $line);
});

$moduleDir = getenv('PAYVIFY_MODULE_DIR') ?: '/module/app/code/Payvify/Payment';
if (!is_dir($moduleDir)) {
    fwrite(STDERR, "Module folder not found: {$moduleDir}\n");
    exit(2);
}
define('PAYVIFY_MODULE_DIR', rtrim($moduleDir, '/'));

require __DIR__ . '/stubs.php';
require __DIR__ . '/stubs-extra.php';

spl_autoload_register(static function (string $class): void {
    $prefix = 'Payvify\\Payment\\';
    if (strpos($class, $prefix) !== 0) {
        return;
    }
    $file = PAYVIFY_MODULE_DIR . '/' . str_replace('\\', '/', substr($class, strlen($prefix))) . '.php';
    if (is_file($file)) {
        require $file;
    }
});

use Payvify\Payment\Model\AmountResolver;
use Payvify\Payment\Model\Api\Client;
use Payvify\Payment\Model\Config;
use Payvify\Payment\Model\InvoiceAmount;
use Payvify\Payment\Model\InvoiceCreator;
use Payvify\Payment\Model\InvoiceRecords;
use Payvify\Payment\Model\Logger;
use Payvify\Payment\Model\OrderFinder;
use Payvify\Payment\Model\OrderLock;
use Payvify\Payment\Model\OrderToken;
use Payvify\Payment\Model\PaymentUpdater;
use Payvify\Payment\Model\PendingOrderGuard;
use Payvify\Payment\Model\Rails;
use Payvify\Payment\Model\SettingsValidator;
use Payvify\Payment\Model\WebhookProcessor;
use Payvify\Payment\Model\WebhookValidator;

/**
 * Builds the module's object graph over the stubs. Test values only: the key and
 * the secrets below are made up and match nothing real.
 */
final class TestKit
{
    public const API_KEY = 'pvf_live_0123456789abcdef0123456789abcdef0123456789abcdef';

    public const SECRET = 'whsec_00112233445566778899aabbccddeeff0011223344556677';

    public const SECRET_STORE_2 = 'whsec_ffeeddccbbaa99887766554433221100ffeeddccbbaa9988';

    /** @var StubScopeConfig */
    public $scope;

    /** @var StubStoreManager */
    public $stores;

    /** @var StubLogger */
    public $log;

    /** @var StubEncryptor */
    public $encryptor;

    /** @var array<string, object> */
    private $instances = [];

    /**
     * @param array<string, mixed> $settings payment/payvify/* overrides (default scope)
     * @param bool $resetDb false keeps the fake database (the e2e receiver shares it through a file)
     */
    public function __construct(array $settings = [], string $storeBaseUrl = 'https://shop.example/', bool $resetDb = true)
    {
        if ($resetDb) {
            FakeDb::reset();
        }
        FakeConnection::$locks = 0;
        FakeConnection::$namedLocks = [];
        FakeConnection::$namedLockLog = [];
        FakeConnection::$onNamedLock = null;
        \Magento\Framework\FlagManager::$flags = [];
        \Magento\Framework\HTTP\Client\Curl::$requests = [];
        \Magento\Framework\HTTP\Client\CurlFactory::$responder = null;
        \Magento\Framework\DB\Transaction::$failNext = false;
        \Magento\Directory\Model\Currency::$rates = [];
        \Magento\Sales\Model\Order\Email\Sender\OrderSender::$sent = [];
        \Magento\Sales\Model\Order\Email\Sender\InvoiceSender::$sent = [];
        \Magento\Framework\App\DeploymentConfig::$values = ['crypt/key' => 'test-crypt-key-0123456789abcdef'];

        $this->encryptor = new StubEncryptor();
        $this->scope = new StubScopeConfig();
        $this->scope->default = array_merge([
            'payment/payvify/active' => '1',
            'payment/payvify/title' => 'Pay with crypto',
            'payment/payvify/description' => SettingsValidator::DEFAULT_DESCRIPTION,
            // Saved encrypted, as Magento stores it.
            'payment/payvify/api_key' => $this->encryptor->encrypt(self::API_KEY),
            'payment/payvify/webhook_secret' => $this->encryptor->encrypt(self::SECRET),
            'payment/payvify/api_base' => 'https://payvify.io',
            'payment/payvify/coins' => 'customer_choice',
            'payment/payvify/debug' => '1',
            'payment/payvify/order_status' => 'pending_payment',
        ], $this->prefixed($settings));

        $this->stores = new StubStoreManager();
        $this->stores->stores[1] = new StubStore([
            'store_id' => 1,
            'name' => 'Default Store View',
            'base_url' => $storeBaseUrl,
            'frontend_name' => 'Luma Shop',
            'base_currency_code' => 'USD',
        ]);
        StubContext::$storeManager = $this->stores;
        $this->log = new StubLogger();
    }

    /**
     * A second store view with its own Payvify store (secret).
     */
    public function addSecondStore(string $secret = self::SECRET_STORE_2): void
    {
        $this->stores->stores[2] = new StubStore([
            'store_id' => 2,
            'name' => 'German Store View',
            'base_url' => 'https://shop.example/de/',
            'frontend_name' => 'Luma Shop DE',
            'base_currency_code' => 'EUR',
        ]);
        $this->scope->stores[2] = ['payment/payvify/webhook_secret' => $this->encryptor->encrypt($secret)];
    }

    /**
     * @param array<string, mixed> $settings
     */
    public function set(array $settings, ?int $storeId = null): void
    {
        if ($storeId === null) {
            $this->scope->default = array_merge($this->scope->default, $this->prefixed($settings));
        } else {
            $this->scope->stores[$storeId] = array_merge($this->scope->stores[$storeId] ?? [], $this->prefixed($settings));
        }
        $this->instances = [];
    }

    public function config(): Config
    {
        return $this->once('config', function () {
            return new Config($this->scope, $this->encryptor, $this->stores, new SettingsValidator(), new Rails());
        });
    }

    public function logger(): Logger
    {
        return $this->once('logger', function () {
            return new Logger($this->log, $this->scope);
        });
    }

    public function client(): Client
    {
        return $this->once('client', function () {
            return new Client(new \Magento\Framework\HTTP\Client\CurlFactory());
        });
    }

    public function orderLock(): OrderLock
    {
        return $this->once('lock', function () {
            return new OrderLock(new \Magento\Sales\Model\ResourceModel\Order(), new \Magento\Sales\Model\OrderFactory());
        });
    }

    public function finder(): OrderFinder
    {
        return new OrderFinder(new \Magento\Sales\Model\ResourceModel\Order());
    }

    public function amounts(): AmountResolver
    {
        return new AmountResolver(new \Magento\Directory\Model\CurrencyFactory(), new InvoiceAmount());
    }

    public function tokens(): OrderToken
    {
        return new OrderToken(new \Magento\Framework\App\DeploymentConfig());
    }

    public function updater(): PaymentUpdater
    {
        return $this->once('updater', function () {
            return new PaymentUpdater(
                $this->orderLock(),
                new \Magento\Sales\Model\ResourceModel\Order(),
                new WebhookValidator(),
                new InvoiceRecords(),
                $this->amounts(),
                new \Magento\Sales\Model\Service\InvoiceService(),
                new \Magento\Framework\DB\TransactionFactory(),
                new \Magento\Sales\Model\Order\Email\Sender\OrderSender(),
                new \Magento\Sales\Model\Order\Email\Sender\InvoiceSender(),
                $this->config(),
                new SettingsValidator(),
                $this->client(),
                $this->logger()
            );
        });
    }

    public function creator(): InvoiceCreator
    {
        return $this->once('creator', function () {
            return new InvoiceCreator(
                $this->config(),
                new SettingsValidator(),
                $this->client(),
                $this->amounts(),
                new InvoiceAmount(),
                new Rails(),
                new WebhookValidator(),
                new InvoiceRecords(),
                $this->orderLock(),
                new \Magento\Sales\Model\ResourceModel\Order(),
                $this->tokens(),
                new StubProductMetadata(),
                $this->logger()
            );
        });
    }

    public function guard(): PendingOrderGuard
    {
        return $this->once('guard', function () {
            return new PendingOrderGuard($this->orderLock(), new InvoiceRecords(), $this->logger());
        });
    }

    public function processor(): WebhookProcessor
    {
        return $this->once('processor', function () {
            return new WebhookProcessor(
                $this->config(),
                new WebhookValidator(),
                $this->finder(),
                $this->orderLock(),
                new InvoiceRecords(),
                $this->updater(),
                $this->stores,
                $this->logger()
            );
        });
    }

    /**
     * An order placed with Payvify (Pending Payment), optionally with invoice records.
     *
     * @param array<string, mixed> $order
     * @param array<string, array<string, mixed>> $records invoice id => record
     */
    public function order(array $order = [], array $records = []): int
    {
        $info = ['method_title' => 'Pay with crypto'];
        if ($records) {
            $full = [];
            foreach ($records as $id => $record) {
                $full[$id] = array_merge([
                    'id' => $id,
                    'payment_url' => 'https://payvify.io/pay/' . $id,
                    'expires_at' => time() + 1800,
                    'created_at' => time() - 60,
                    'amount' => '25.00',
                    'amount_currency' => 'USD',
                    'source' => 'order',
                    'rate' => '1',
                    'status' => 'pending',
                ], $record);
            }
            $info[InvoiceRecords::INFO_KEY] = (string) json_encode($full, JSON_UNESCAPED_SLASHES);
            $info['payvify_invoice_id'] = (string) array_key_last($full);
            $info['payvify_status'] = (string) $full[array_key_last($full)]['status'];
        }

        return FakeDb::insertOrder($order, 'payvify', $info);
    }

    /**
     * A webhook body like the one Payvify sends.
     *
     * @param array<string, mixed> $overrides
     */
    public static function body(array $overrides = []): string
    {
        $body = array_merge([
            'event' => 'invoice.paid',
            'invoice_id' => 'inv_0123456789abcdef0123',
            'order_id' => '000000001',
            'merchant_id' => 'mrc_test',
            'status' => 'paid',
            'base_amount' => 25.0,
            'amount_currency' => 'USD',
            'requested_amount' => 25.0,
            'pay_amount' => '25.00',
            'merchant_amount' => '24.88',
            'fee_amount' => '0.13',
            'fee_percent' => 0.5,
            'currency' => 'USDC',
            'network' => 'base',
            'settlement_mode' => 'router_split',
            'merchant_wallet' => '0x000000000000000000000000000000000000dEaD',
            'payer_wallet' => '0x1111111111111111111111111111111111111111',
            'tx_hash' => '0x' . str_repeat('ab', 32),
            'confirmations' => 3,
            'metadata' => ['platform' => 'magento'],
            'paid_at' => gmdate('Y-m-d\TH:i:s\Z'),
            'timestamp' => gmdate('Y-m-d\TH:i:s') . '.123Z',
        ], $overrides);
        foreach ($overrides as $key => $value) {
            if ($value === null) {
                unset($body[$key]);
            }
        }

        return (string) json_encode($body, JSON_UNESCAPED_SLASHES);
    }

    public static function sign(string $body, string $secret = self::SECRET): string
    {
        return 'sha256=' . hash_hmac('sha256', $body, $secret);
    }

    /**
     * @return array{0: int, 1: array<string, mixed>}
     */
    public function webhook(string $body, ?string $signature = null): array
    {
        return $this->processor()->handle($body, $signature ?? self::sign($body));
    }

    /**
     * @param array<string, mixed> $settings
     * @return array<string, mixed>
     */
    private function prefixed(array $settings): array
    {
        $out = [];
        foreach ($settings as $key => $value) {
            $out[strpos($key, '/') === false ? 'payment/payvify/' . $key : $key] = $value;
        }

        return $out;
    }

    /**
     * @template T of object
     * @param callable(): T $make
     * @return T
     */
    private function once(string $name, callable $make)
    {
        if (!isset($this->instances[$name])) {
            $this->instances[$name] = $make();
        }

        return $this->instances[$name];
    }
}
