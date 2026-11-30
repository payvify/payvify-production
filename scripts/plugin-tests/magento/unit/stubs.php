<?php
/**
 * Small stand-ins for the Magento 2.4 classes the Payvify module uses, so its
 * real classes run in plain PHP. Each stub keeps the signature the module calls
 * and the behaviour the module relies on (for example Order::canInvoice(), the
 * offline capture in Invoice::register(), a transaction that rolls back the fake
 * database). They are not Magento: see README.md for what is and is not covered.
 */

declare(strict_types=1);

namespace {
    /**
     * The fake database: orders with their payment, comments, invoices and
     * transactions. Loading always builds new objects from the stored arrays, so
     * a stale object never sees later changes (as with a real database).
     */
    final class FakeDb
    {
        /** @var array<int, array<string, mixed>> */
        public static $orders = [];

        /** @var int */
        public static $level = 0;

        /** @var array<int, array<string, mixed>>|null */
        private static $snapshot = null;

        /** @var string|null file used to share the database between PHP processes (e2e) */
        public static $file = null;

        public static function reset(): void
        {
            self::$orders = [];
            self::$level = 0;
            self::$snapshot = null;
        }

        public static function load(): void
        {
            if (self::$file !== null && is_file(self::$file)) {
                $data = json_decode((string) file_get_contents(self::$file), true);
                self::$orders = [];
                foreach (is_array($data) ? $data : [] as $id => $row) {
                    self::$orders[(int) $id] = $row;
                }
            }
        }

        public static function persist(): void
        {
            if (self::$file !== null) {
                file_put_contents(self::$file, json_encode(self::$orders, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES), LOCK_EX);
            }
        }

        public static function begin(): void
        {
            if (self::$level === 0) {
                self::$snapshot = self::$orders;
            }
            ++self::$level;
        }

        public static function commit(): void
        {
            if (self::$level <= 0) {
                throw new \LogicException('commit without a transaction');
            }
            --self::$level;
            if (self::$level === 0) {
                self::$snapshot = null;
                self::persist();
            }
        }

        public static function rollBack(): void
        {
            if (self::$level <= 0) {
                throw new \LogicException('rollback without a transaction');
            }
            --self::$level;
            if (self::$level === 0 && self::$snapshot !== null) {
                self::$orders = self::$snapshot;
                self::$snapshot = null;
            }
        }

        /**
         * @param array<string, mixed> $order
         * @param array<string, mixed> $additionalInformation
         */
        public static function insertOrder(array $order, string $method = 'payvify', array $additionalInformation = []): int
        {
            $id = (int) ($order['entity_id'] ?? (count(self::$orders) + 1));
            self::$orders[$id] = array_merge([
                'entity_id' => $id,
                'increment_id' => sprintf('%09d', $id),
                'store_id' => 1,
                'state' => 'pending_payment',
                'status' => 'pending_payment',
                'order_currency_code' => 'USD',
                'base_currency_code' => 'USD',
                'grand_total' => '25.0000',
                'base_grand_total' => '25.0000',
                'total_paid' => null,
                'base_total_paid' => null,
                'total_qty_ordered' => '1.0000',
                'created_at' => gmdate('Y-m-d H:i:s'),
                'email_sent' => null,
                'quote_id' => 100 + $id,
            ], $order, [
                'payment' => ['method' => $method, 'additional_information' => $additionalInformation],
                'histories' => [],
                'invoices' => [],
                'transactions' => [],
            ]);
            self::persist();

            return $id;
        }

        /**
         * @return array<string, mixed>
         */
        public static function row(int $id): array
        {
            if (!isset(self::$orders[$id])) {
                throw new \RuntimeException('no order ' . $id);
            }

            return self::$orders[$id];
        }

        public static function save(\Magento\Sales\Model\Order $order): void
        {
            $id = (int) $order->getEntityId();
            $data = $order->getData();
            unset($data['payment'], $data['histories'], $data['invoices'], $data['transactions']);
            $payment = $order->getPayment();
            $row = $data;
            $row['payment'] = $payment !== null
                ? ['method' => (string) $payment->getMethod(), 'additional_information' => $payment->getAdditionalInformation()]
                : ['method' => '', 'additional_information' => []];
            $row['histories'] = $order->getStatusHistories();
            $row['invoices'] = $order->getSavedInvoices();
            $row['transactions'] = $payment !== null ? $payment->getTransactions() : [];
            self::$orders[$id] = $row;
            if (self::$level === 0) {
                self::persist();
            }
        }
    }

    /**
     * __() as Magento defines it: a Phrase that renders %1, %2 ... with the arguments.
     *
     * @param mixed ...$args
     */
    function __(...$args): \Magento\Framework\Phrase
    {
        $text = array_shift($args);
        if (isset($args[0]) && is_array($args[0])) {
            $args = $args[0];
        }

        return new \Magento\Framework\Phrase((string) $text, $args);
    }
}

namespace Psr\Log {
    interface LoggerInterface
    {
        public function emergency($message, array $context = []);
        public function alert($message, array $context = []);
        public function critical($message, array $context = []);
        public function error($message, array $context = []);
        public function warning($message, array $context = []);
        public function notice($message, array $context = []);
        public function info($message, array $context = []);
        public function debug($message, array $context = []);
        public function log($level, $message, array $context = []);
    }
}

namespace Magento\Framework {
    class Phrase
    {
        /** @var string */
        private $text;

        /** @var array<int|string, mixed> */
        private $arguments;

        /**
         * @param array<int|string, mixed> $arguments
         */
        public function __construct($text, array $arguments = [])
        {
            $this->text = (string) $text;
            $this->arguments = $arguments;
        }

        public function render()
        {
            $text = $this->text;
            foreach (array_values($this->arguments) as $i => $value) {
                $text = str_replace('%' . ($i + 1), (string) $value, $text);
            }

            return $text;
        }

        public function getText()
        {
            return $this->text;
        }

        public function __toString()
        {
            return $this->render();
        }
    }

    class DataObject
    {
        /** @var array<string, mixed> */
        protected $_data = [];

        /**
         * @param array<string, mixed> $data
         */
        public function __construct(array $data = [])
        {
            $this->_data = $data;
        }

        public function getData($key = '', $index = null)
        {
            if ($key === '' || $key === null) {
                return $this->_data;
            }

            return $this->_data[$key] ?? null;
        }

        public function setData($key, $value = null)
        {
            if (is_array($key)) {
                $this->_data = $key;
            } else {
                $this->_data[$key] = $value;
            }

            return $this;
        }

        /**
         * @param array<string, mixed> $arr
         */
        public function addData(array $arr)
        {
            foreach ($arr as $k => $v) {
                $this->_data[$k] = $v;
            }

            return $this;
        }

        public function unsetData($key = null)
        {
            if ($key === null) {
                $this->_data = [];
            } else {
                unset($this->_data[$key]);
            }

            return $this;
        }

        public function hasData($key = '')
        {
            return array_key_exists($key, $this->_data);
        }

        public function __call($method, $args)
        {
            $prefix = substr($method, 0, 3);
            $key = strtolower((string) preg_replace('/(.)([A-Z])/', '$1_$2', substr($method, 3)));
            switch ($prefix) {
                case 'get':
                    return $this->getData($key);
                case 'set':
                    return $this->setData($key, $args[0] ?? null);
                case 'uns':
                    return $this->unsetData($key);
                case 'has':
                    return $this->hasData($key);
            }
            throw new \BadMethodCallException('Invalid method ' . static::class . '::' . $method);
        }
    }

    class FlagManager
    {
        /** @var array<string, mixed> */
        public static $flags = [];

        public function getFlagData(string $flagCode)
        {
            return self::$flags[$flagCode] ?? null;
        }

        public function saveFlag(string $flagCode, $value): bool
        {
            self::$flags[$flagCode] = $value;

            return true;
        }

        public function deleteFlag(string $flagCode): bool
        {
            unset(self::$flags[$flagCode]);

            return true;
        }
    }

    interface UrlInterface
    {
        public const URL_TYPE_LINK = 'link';
        public const URL_TYPE_WEB = 'web';
    }
}

namespace Magento\Framework\Exception {
    class LocalizedException extends \Exception
    {
        /** @var \Magento\Framework\Phrase */
        protected $phrase;

        public function __construct(\Magento\Framework\Phrase $phrase, ?\Exception $cause = null, $code = 0)
        {
            $this->phrase = $phrase;
            parent::__construct($phrase->render(), (int) $code, $cause);
        }
    }

    class NoSuchEntityException extends LocalizedException
    {
    }
}

namespace Magento\Framework\App\Config {
    interface ScopeConfigInterface
    {
        public const SCOPE_TYPE_DEFAULT = 'default';

        public function getValue($path, $scopeType = self::SCOPE_TYPE_DEFAULT, $scopeCode = null);

        public function isSetFlag($path, $scopeType = self::SCOPE_TYPE_DEFAULT, $scopeCode = null);
    }
}

namespace Magento\Store\Model {
    interface ScopeInterface
    {
        public const SCOPE_STORES = 'stores';
        public const SCOPE_GROUPS = 'groups';
        public const SCOPE_WEBSITES = 'websites';
        public const SCOPE_STORE = 'store';
        public const SCOPE_GROUP = 'group';
        public const SCOPE_WEBSITE = 'website';
    }

    interface StoreManagerInterface
    {
        public function getStore($storeId = null);

        public function getStores($withDefault = false, $codeKey = false);

        public function getWebsite($websiteId = null);

        public function getDefaultStoreView();
    }
}

namespace Magento\Framework\Encryption {
    interface EncryptorInterface
    {
        public function getHash($password, $salt = false);

        public function hash($data);

        public function validateHash($password, $hash);

        public function isValidHash($password, $hash);

        public function validateHashVersion($hash, $validateCount = false);

        public function encrypt($data);

        public function decrypt($data);

        public function validateKey($key);
    }
}

namespace Magento\Framework\App {
    interface ProductMetadataInterface
    {
        public function getVersion();

        public function getEdition();

        public function getName();
    }

    class DeploymentConfig
    {
        /** @var array<string, mixed> */
        public static $values = ['crypt/key' => 'test-crypt-key-0123456789abcdef'];

        public function get($key = null, $defaultValue = null)
        {
            return self::$values[$key] ?? $defaultValue;
        }
    }

    interface ActionInterface
    {
        public function execute();
    }

    interface RequestInterface
    {
        public function getParam($key, $defaultValue = null);
    }

    interface CsrfAwareActionInterface extends ActionInterface
    {
        public function createCsrfValidationException(RequestInterface $request): ?Request\InvalidRequestException;

        public function validateForCsrf(RequestInterface $request): ?bool;
    }
}

namespace Magento\Framework\App\Action {
    interface HttpPostActionInterface extends \Magento\Framework\App\ActionInterface
    {
    }

    interface HttpGetActionInterface extends \Magento\Framework\App\ActionInterface
    {
    }
}

namespace Magento\Framework\App\Request {
    class InvalidRequestException extends \RuntimeException
    {
    }

    class Http implements \Magento\Framework\App\RequestInterface
    {
        /** @var string */
        public $content = '';

        /** @var array<string, string> */
        public $headers = [];

        /** @var array<string, mixed> */
        public $params = [];

        public function getContent()
        {
            return $this->content;
        }

        public function getHeader($name, $default = false)
        {
            foreach ($this->headers as $key => $value) {
                if (strcasecmp($key, $name) === 0) {
                    return $value;
                }
            }

            return $default;
        }

        public function getParam($key, $defaultValue = null)
        {
            return $this->params[$key] ?? $defaultValue;
        }
    }
}

namespace Magento\Framework\Controller\Result {
    class Json
    {
        /** @var int */
        public $code = 200;

        /** @var array<string, string> */
        public $headers = [];

        /** @var mixed */
        public $data;

        public function setHttpResponseCode($httpCode)
        {
            $this->code = (int) $httpCode;

            return $this;
        }

        public function setHeader($name, $value, $replace = false)
        {
            $this->headers[$name] = (string) $value;

            return $this;
        }

        public function setData($data, $cycleCheck = false, $options = [])
        {
            $this->data = $data;

            return $this;
        }
    }

    class JsonFactory
    {
        public function create(array $data = [])
        {
            return new Json();
        }
    }

    class Redirect
    {
        /** @var string */
        public $url = '';

        /** @var string */
        public $path = '';

        public function setUrl($url)
        {
            $this->url = (string) $url;
            $this->path = '';

            return $this;
        }

        public function setPath($path, array $params = [])
        {
            $this->path = (string) $path;
            $this->url = '';

            return $this;
        }
    }

    class RedirectFactory
    {
        public function create(array $data = [])
        {
            return new Redirect();
        }
    }
}

namespace Magento\Framework\Message {
    interface ManagerInterface
    {
        public function addErrorMessage($message, $group = null);

        public function addSuccessMessage($message, $group = null);

        public function addNoticeMessage($message, $group = null);
    }
}

namespace Magento\Framework\HTTP\Client {
    /**
     * Magento's curl client, reduced to what the module uses, with the same header
     * handling (the first header line is the status line). A test can set
     * CurlFactory::$responder to answer without a network.
     */
    class Curl
    {
        /** @var array<string, string> */
        protected $_headers = [];

        /** @var int */
        protected $_timeout = 300;

        /** @var array<int, mixed> */
        protected $_curlUserOptions = [];

        /** @var string */
        protected $_responseBody = '';

        /** @var int */
        protected $_responseStatus = 0;

        /** @var int */
        protected $_headerCount = 0;

        /** @var array<int, array<string, mixed>> */
        public static $requests = [];

        public function setTimeout($value)
        {
            $this->_timeout = (int) $value;
        }

        public function setHeaders($headers)
        {
            $this->_headers = $headers;
        }

        public function addHeader($name, $value)
        {
            $this->_headers[$name] = $value;
        }

        public function setOption($name, $value)
        {
            $this->_curlUserOptions[$name] = $value;
        }

        public function get($uri)
        {
            $this->makeRequest('GET', $uri);
        }

        public function post($uri, $params)
        {
            $this->makeRequest('POST', $uri, $params);
        }

        public function getStatus()
        {
            return $this->_responseStatus;
        }

        public function getBody()
        {
            return $this->_responseBody;
        }

        protected function makeRequest($method, $uri, $params = [])
        {
            self::$requests[] = ['method' => $method, 'uri' => $uri, 'body' => is_string($params) ? $params : '', 'headers' => $this->_headers, 'options' => $this->_curlUserOptions, 'timeout' => $this->_timeout];
            if (CurlFactory::$responder !== null) {
                [$status, $body] = call_user_func(CurlFactory::$responder, $method, $uri, is_string($params) ? $params : '', $this->_headers);
                if ($status === 0) {
                    throw new \Exception('Could not resolve host: test');
                }
                $this->_responseStatus = (int) $status;
                $this->_responseBody = (string) $body;

                return;
            }
            $ch = curl_init();
            curl_setopt($ch, CURLOPT_PROTOCOLS, CURLPROTO_HTTP | CURLPROTO_HTTPS | CURLPROTO_FTP | CURLPROTO_FTPS);
            curl_setopt($ch, CURLOPT_URL, $uri);
            if ($method === 'POST') {
                curl_setopt($ch, CURLOPT_POST, 1);
                curl_setopt($ch, CURLOPT_POSTFIELDS, is_array($params) ? http_build_query($params) : $params);
            } else {
                curl_setopt($ch, CURLOPT_HTTPGET, 1);
            }
            $heads = [];
            foreach ($this->_headers as $k => $v) {
                $heads[] = $k . ': ' . $v;
            }
            curl_setopt($ch, CURLOPT_HTTPHEADER, $heads);
            curl_setopt($ch, CURLOPT_TIMEOUT, $this->_timeout);
            curl_setopt($ch, CURLOPT_RETURNTRANSFER, 1);
            $this->_headerCount = 0;
            curl_setopt($ch, CURLOPT_HEADERFUNCTION, function ($curl, $data) {
                if ($this->_headerCount === 0) {
                    $line = explode(' ', trim($data), 3);
                    if (count($line) < 2) {
                        throw new \Exception('Invalid response line returned from server: ' . $data);
                    }
                    $this->_responseStatus = (int) $line[1];
                }
                ++$this->_headerCount;

                return strlen($data);
            });
            foreach ($this->_curlUserOptions as $k => $v) {
                curl_setopt($ch, $k, $v);
            }
            $this->_responseBody = (string) curl_exec($ch);
            $err = curl_errno($ch);
            if ($err) {
                $message = curl_error($ch);
                curl_close($ch);
                throw new \Exception($message);
            }
            curl_close($ch);
        }
    }

    class CurlFactory
    {
        /** @var callable|null */
        public static $responder = null;

        public function create(array $data = [])
        {
            return new Curl();
        }
    }
}

namespace Magento\Framework\DB {
    class Transaction
    {
        /** @var bool the next save fails half way (tests the rollback) */
        public static $failNext = false;

        /** @var array<int, object> */
        private $objects = [];

        public function addObject($object, $alias = '')
        {
            $this->objects[] = $object;

            return $this;
        }

        public function save()
        {
            \FakeDb::begin();
            try {
                if (self::$failNext) {
                    self::$failNext = false;
                    foreach ($this->objects as $object) {
                        if ($object instanceof \Magento\Sales\Model\Order) {
                            \FakeDb::save($object);
                        }
                    }
                    throw new \RuntimeException('Deadlock found when trying to get lock (simulated)');
                }
                foreach ($this->objects as $object) {
                    if ($object instanceof \Magento\Sales\Model\Order\Invoice) {
                        $object->markSaved();
                    } elseif ($object instanceof \Magento\Sales\Model\Order) {
                        \FakeDb::save($object);
                    }
                }
            } catch (\Throwable $e) {
                \FakeDb::rollBack();
                throw $e;
            }
            \FakeDb::commit();

            return $this;
        }
    }

    class TransactionFactory
    {
        public function create(array $data = [])
        {
            return new Transaction();
        }
    }
}

namespace Magento\Directory\Model {
    class Currency extends \Magento\Framework\DataObject
    {
        /** @var array<string, array<string, float>> from => to => rate (Stores > Currency Rates) */
        public static $rates = [];

        public function load($id, $field = null)
        {
            $this->setData('currency_code', $id);

            return $this;
        }

        public function getCode()
        {
            return $this->getData('currency_code');
        }

        public function getRate($toCurrency)
        {
            $from = (string) $this->getCode();
            if ($from === $toCurrency) {
                return 1;
            }

            return self::$rates[$from][$toCurrency] ?? false;
        }
    }

    class CurrencyFactory
    {
        public function create(array $data = [])
        {
            return new Currency();
        }
    }
}

namespace Magento\Sales\Api {
    interface OrderManagementInterface
    {
        public function cancel($id);
    }
}

namespace Magento\Checkout\Model {
    /**
     * The checkout session: last_order_id (entity id), last_real_order_id, last_success_quote_id.
     */
    class Session extends \Magento\Framework\DataObject
    {
        /** @var bool */
        public $restored = false;

        public function getLastRealOrder()
        {
            $order = new \Magento\Sales\Model\Order();
            $id = (int) $this->getData('last_order_id');
            if ($id > 0) {
                (new \Magento\Sales\Model\ResourceModel\Order())->load($order, $id);
            }

            return $order;
        }

        public function restoreQuote()
        {
            $this->restored = true;

            return true;
        }
    }
}

namespace Magento\Sales\Model {
    class Order extends \Magento\Framework\DataObject
    {
        public const STATE_NEW = 'new';
        public const STATE_PENDING_PAYMENT = 'pending_payment';
        public const STATE_PROCESSING = 'processing';
        public const STATE_COMPLETE = 'complete';
        public const STATE_CLOSED = 'closed';
        public const STATE_CANCELED = 'canceled';
        public const STATE_HOLDED = 'holded';
        public const STATE_PAYMENT_REVIEW = 'payment_review';

        /** @var Order\Payment|null */
        private $payment = null;

        /** @var array<int, array<string, mixed>> */
        private $histories = [];

        /** @var array<int, array<string, mixed>> */
        private $savedInvoices = [];

        public function getPayment()
        {
            return $this->payment;
        }

        public function setPayment($payment)
        {
            $this->payment = $payment;
            $payment->setOrder($this);

            return $this;
        }

        public function getEntityId()
        {
            return $this->getData('entity_id');
        }

        public function getIncrementId()
        {
            return $this->getData('increment_id');
        }

        public function getStoreId()
        {
            return $this->getData('store_id');
        }

        public function getState()
        {
            return $this->getData('state');
        }

        public function setState($state)
        {
            return $this->setData('state', $state);
        }

        public function getStatus()
        {
            return $this->getData('status');
        }

        public function setStatus($status)
        {
            return $this->setData('status', $status);
        }

        public function canInvoice()
        {
            if (in_array($this->getState(), [self::STATE_CANCELED, self::STATE_COMPLETE, self::STATE_CLOSED, self::STATE_HOLDED, self::STATE_PAYMENT_REVIEW], true)) {
                return false;
            }

            return !$this->getData('fully_invoiced');
        }

        public function addCommentToStatusHistory($comment, $status = false, $isVisibleOnFront = false)
        {
            $this->histories[] = [
                'comment' => (string) $comment,
                'status' => $status === false ? $this->getStatus() : $status,
                'is_visible_on_front' => (bool) $isVisibleOnFront,
            ];

            return $this;
        }

        /**
         * @param array<int, array<string, mixed>> $histories
         */
        public function setLoadedHistories(array $histories): void
        {
            $this->histories = $histories;
        }

        public function getStatusHistories()
        {
            return $this->histories;
        }

        /**
         * @param array<int, array<string, mixed>> $invoices
         */
        public function setSavedInvoices(array $invoices): void
        {
            $this->savedInvoices = $invoices;
        }

        public function getSavedInvoices(): array
        {
            return $this->savedInvoices;
        }

        public function addSavedInvoice(array $invoice): void
        {
            $this->savedInvoices[] = $invoice;
        }

        public function getConfig()
        {
            return new Order\Config();
        }

        public function getStatusLabel()
        {
            return ucfirst(str_replace('_', ' ', (string) $this->getStatus()));
        }

        public function getStore()
        {
            return \StubContext::$storeManager->getStore($this->getStoreId());
        }

        public function getOrderCurrencyCode()
        {
            return $this->getData('order_currency_code');
        }

        public function getBaseCurrencyCode()
        {
            return $this->getData('base_currency_code');
        }

        public function getGrandTotal()
        {
            return $this->getData('grand_total');
        }

        public function getBaseGrandTotal()
        {
            return $this->getData('base_grand_total');
        }

        public function getBaseTotalPaid()
        {
            return $this->getData('base_total_paid');
        }

        public function getEmailSent()
        {
            return $this->getData('email_sent');
        }

        public function cancel()
        {
            $this->setState(self::STATE_CANCELED);
            $this->setStatus('canceled');

            return $this;
        }
    }

    class OrderFactory
    {
        public function create(array $data = [])
        {
            return new Order();
        }
    }
}

namespace Magento\Sales\Model\Order {
    class Config
    {
        public function getStateDefaultStatus($state)
        {
            return (string) $state;
        }
    }

    class Payment extends \Magento\Framework\DataObject
    {
        /** @var \Magento\Sales\Model\Order|null */
        private $order = null;

        /** @var array<int, array<string, mixed>> */
        private $transactions = [];

        /** @var array<string, mixed> */
        private $transactionAdditionalInfo = [];

        public function setOrder($order)
        {
            $this->order = $order;

            return $this;
        }

        public function getOrder()
        {
            return $this->order;
        }

        public function getMethod()
        {
            return $this->getData('method');
        }

        public function getAdditionalInformation($key = null)
        {
            $info = $this->getData('additional_information');
            $info = is_array($info) ? $info : [];
            if ($key === null) {
                return $info;
            }

            return $info[$key] ?? null;
        }

        public function setAdditionalInformation($key, $value = null)
        {
            $info = $this->getAdditionalInformation();
            if (!is_scalar($value) && $value !== null) {
                throw new \InvalidArgumentException('The module must keep additional information scalar (REST API).');
            }
            $info[$key] = $value;
            $this->setData('additional_information', $info);

            return $this;
        }

        public function setTransactionAdditionalInfo($key, $value)
        {
            $this->transactionAdditionalInfo[$key] = $value;
        }

        public function addTransaction($type, $salesDocument = null, $failSafe = false)
        {
            $txnId = (string) $this->getData('transaction_id');
            foreach ($this->transactions as $existing) {
                if ($existing['txn_id'] === $txnId) {
                    return $existing;
                }
            }
            $transaction = [
                'txn_id' => $txnId,
                'type' => $type,
                'is_closed' => (bool) $this->getData('is_transaction_closed'),
                'details' => $this->transactionAdditionalInfo,
            ];
            $this->transactions[] = $transaction;
            $this->transactionAdditionalInfo = [];
            if ($salesDocument !== null) {
                $salesDocument->setTransactionId($txnId);
            }

            return $transaction;
        }

        /**
         * @param array<int, array<string, mixed>> $transactions
         */
        public function setLoadedTransactions(array $transactions): void
        {
            $this->transactions = $transactions;
        }

        public function getTransactions(): array
        {
            return $this->transactions;
        }
    }

    class Invoice extends \Magento\Framework\DataObject
    {
        public const CAPTURE_ONLINE = 'online';
        public const CAPTURE_OFFLINE = 'offline';
        public const NOT_CAPTURE = 'not_capture';

        /** @var \Magento\Sales\Model\Order */
        private $order;

        /** @var bool */
        private $registered = false;

        public function __construct(\Magento\Sales\Model\Order $order, array $data = [])
        {
            parent::__construct($data);
            $this->order = $order;
        }

        public function getOrder()
        {
            return $this->order;
        }

        public function getTotalQty()
        {
            return $this->getData('total_qty');
        }

        public function register()
        {
            if ($this->registered) {
                throw new \Magento\Framework\Exception\LocalizedException(__('We cannot register an existing invoice'));
            }
            $this->registered = true;
            if ($this->getData('requested_capture_case') === self::CAPTURE_OFFLINE) {
                $this->setData('state', 'paid');
                $this->order->setData('total_paid', (float) $this->order->getGrandTotal() + (float) $this->order->getData('total_paid'));
                $this->order->setData('base_total_paid', (float) $this->order->getBaseGrandTotal() + (float) $this->order->getData('base_total_paid'));
            }
            $this->order->setData('fully_invoiced', true);

            return $this;
        }

        public function markSaved(): void
        {
            $this->order->addSavedInvoice([
                'state' => $this->getData('state'),
                'transaction_id' => $this->getData('transaction_id'),
                'grand_total' => $this->order->getGrandTotal(),
            ]);
        }
    }
}

namespace Magento\Sales\Model\Order\Payment {
    class Transaction
    {
        public const TYPE_PAYMENT = 'payment';
        public const TYPE_ORDER = 'order';
        public const TYPE_AUTH = 'authorization';
        public const TYPE_CAPTURE = 'capture';
        public const TYPE_VOID = 'void';
        public const TYPE_REFUND = 'refund';
        public const RAW_DETAILS = 'raw_details_info';
    }
}

namespace Magento\Sales\Model\Order\Email\Sender {
    class OrderSender
    {
        /** @var array<int, string> */
        public static $sent = [];

        public function send(\Magento\Sales\Model\Order $order, $forceSyncMode = false)
        {
            self::$sent[] = (string) $order->getIncrementId();
            $order->setData('email_sent', 1);

            return true;
        }
    }

    class InvoiceSender
    {
        /** @var array<int, string> */
        public static $sent = [];

        public function send(\Magento\Sales\Model\Order\Invoice $invoice, $forceSyncMode = false)
        {
            self::$sent[] = (string) $invoice->getOrder()->getIncrementId();

            return true;
        }
    }
}

namespace Magento\Sales\Model\Service {
    class InvoiceService
    {
        public function prepareInvoice(\Magento\Sales\Model\Order $order, array $orderItemsQtyToInvoice = [])
        {
            $qty = $order->canInvoice() ? (float) $order->getData('total_qty_ordered') : 0.0;

            return new \Magento\Sales\Model\Order\Invoice($order, ['total_qty' => $qty]);
        }
    }
}

namespace Magento\Sales\Model\ResourceModel {
    /**
     * The order resource model over FakeDb, with a connection that understands
     * exactly the queries the module builds (OrderLock, OrderFinder).
     */
    class Order
    {
        public function getConnection()
        {
            return new \FakeConnection();
        }

        public function getMainTable()
        {
            return 'sales_order';
        }

        public function getTable($name)
        {
            return (string) $name;
        }

        public function beginTransaction()
        {
            \FakeDb::begin();

            return $this;
        }

        public function commit()
        {
            \FakeDb::commit();

            return $this;
        }

        public function rollBack()
        {
            \FakeDb::rollBack();

            return $this;
        }

        public function load($object, $value, $field = null)
        {
            $id = (int) $value;
            if (!isset(\FakeDb::$orders[$id])) {
                return $this;
            }
            $row = \FakeDb::$orders[$id];
            $data = $row;
            unset($data['payment'], $data['histories'], $data['invoices'], $data['transactions']);
            $object->setData($data);
            $payment = new \Magento\Sales\Model\Order\Payment([
                'method' => $row['payment']['method'],
                'additional_information' => $row['payment']['additional_information'],
            ]);
            $payment->setLoadedTransactions($row['transactions']);
            $object->setPayment($payment);
            $object->setLoadedHistories($row['histories']);
            $object->setSavedInvoices($row['invoices']);

            return $this;
        }

        public function save($object)
        {
            \FakeDb::save($object);

            return $this;
        }
    }
}

namespace {
    final class FakeSelect
    {
        /** @var array<int, array{0: string, 1: mixed}> */
        public $wheres = [];

        /** @var string */
        public $orderSpec = '';

        /** @var int|null */
        public $limit = null;

        /** @var bool */
        public $forUpdate = false;

        public function from($name, $cols = '*')
        {
            return $this;
        }

        public function join($name, $cond, $cols = '*')
        {
            return $this;
        }

        public function where($cond, $value = null)
        {
            $this->wheres[] = [(string) $cond, $value];

            return $this;
        }

        public function order($spec)
        {
            $this->orderSpec = (string) $spec;

            return $this;
        }

        public function limit($count = null, $offset = null)
        {
            $this->limit = $count === null ? null : (int) $count;

            return $this;
        }

        public function forUpdate($flag = true)
        {
            $this->forUpdate = (bool) $flag;

            return $this;
        }
    }

    final class FakeConnection
    {
        /** @var int how many row locks were taken (tests check that changes are locked) */
        public static $locks = 0;

        /** @var array<string, true> named locks (MySQL GET_LOCK) held now */
        public static $namedLocks = [];

        /** @var string[] every GET_LOCK and RELEASE_LOCK, in order ("get <name>", "release <name>") */
        public static $namedLockLog = [];

        /** @var callable|null runs when a named lock is taken, with its name (tests act as a second request there) */
        public static $onNamedLock = null;

        public function select()
        {
            return new FakeSelect();
        }

        public function fetchOne($select, $bind = [])
        {
            if (is_string($select)) {
                return $this->namedLock($select, (array) $bind);
            }
            if ($select->forUpdate) {
                if (FakeDb::$level === 0) {
                    throw new \LogicException('SELECT ... FOR UPDATE outside a transaction');
                }
                ++self::$locks;
            }
            $rows = $this->rows($select);

            return $rows ? $rows[0]['entity_id'] : false;
        }

        public function fetchAll($select, $bind = [])
        {
            return $this->rows($select);
        }

        /**
         * MySQL named locks as the module uses them: SELECT GET_LOCK(?, ?) answers 1
         * when taken, 0 when another session holds it (after the wait); SELECT
         * RELEASE_LOCK(?) answers 1 when it was held.
         *
         * @param array<int, mixed> $bind
         * @return int
         */
        private function namedLock(string $sql, array $bind)
        {
            $name = (string) ($bind[0] ?? '');
            if (strpos($sql, 'SELECT GET_LOCK(?, ?)') === 0) {
                self::$namedLockLog[] = 'get ' . $name;
                if (isset(self::$namedLocks[$name])) {
                    return 0;
                }
                self::$namedLocks[$name] = true;
                if (self::$onNamedLock !== null) {
                    (self::$onNamedLock)($name);
                }

                return 1;
            }
            if (strpos($sql, 'SELECT RELEASE_LOCK(?)') === 0) {
                self::$namedLockLog[] = 'release ' . $name;
                $held = isset(self::$namedLocks[$name]);
                unset(self::$namedLocks[$name]);

                return $held ? 1 : 0;
            }
            throw new \LogicException('FakeConnection does not understand: ' . $sql);
        }

        public function fetchCol($select, $bind = [])
        {
            return array_map(static function (array $row) {
                return $row['entity_id'];
            }, $this->rows($select));
        }

        /**
         * @return array<int, array{entity_id: int, store_id: int}>
         */
        private function rows(FakeSelect $select): array
        {
            $out = [];
            foreach (FakeDb::$orders as $order) {
                $ok = true;
                foreach ($select->wheres as [$cond, $value]) {
                    switch ($cond) {
                        case 'entity_id = ?':
                            $ok = $ok && (int) $order['entity_id'] === (int) $value;
                            break;
                        case 'o.increment_id = ?':
                            $ok = $ok && (string) $order['increment_id'] === (string) $value;
                            break;
                        case 'p.method = ?':
                            $ok = $ok && (string) $order['payment']['method'] === (string) $value;
                            break;
                        case 'o.state IN (?)':
                            $ok = $ok && in_array($order['state'], (array) $value, true);
                            break;
                        case 'o.created_at >= ?':
                            $ok = $ok && strcmp((string) $order['created_at'], (string) $value) >= 0;
                            break;
                        case 'o.entity_id > ?':
                            $ok = $ok && (int) $order['entity_id'] > (int) $value;
                            break;
                        case 'p.additional_information LIKE ?':
                            $needle = trim((string) $value, '%');
                            $ok = $ok && strpos((string) json_encode($order['payment']['additional_information']), $needle) !== false;
                            break;
                        default:
                            throw new \LogicException('FakeConnection does not understand: ' . $cond);
                    }
                }
                if ($ok) {
                    $out[] = ['entity_id' => (int) $order['entity_id'], 'store_id' => (int) $order['store_id']];
                }
            }
            usort($out, static function (array $a, array $b) use ($select): int {
                return stripos($select->orderSpec, 'DESC') !== false ? $b['entity_id'] <=> $a['entity_id'] : $a['entity_id'] <=> $b['entity_id'];
            });

            return $select->limit !== null ? array_slice($out, 0, $select->limit) : $out;
        }
    }

    /**
     * Test doubles for the injected services, and the shared test context.
     */
    final class StubContext
    {
        /** @var StubStoreManager */
        public static $storeManager;
    }

    final class StubScopeConfig implements \Magento\Framework\App\Config\ScopeConfigInterface
    {
        /** @var array<string, mixed> default scope */
        public $default = [];

        /** @var array<int, array<string, mixed>> store view id => values */
        public $stores = [];

        /** @var array<int, array<string, mixed>> website id => values */
        public $websites = [];

        public function getValue($path, $scopeType = self::SCOPE_TYPE_DEFAULT, $scopeCode = null)
        {
            if (($scopeType === 'store' || $scopeType === 'stores')) {
                $storeId = $scopeCode === null ? 1 : (int) $scopeCode;
                if (isset($this->stores[$storeId]) && array_key_exists($path, $this->stores[$storeId])) {
                    return $this->stores[$storeId][$path];
                }
            }
            if (($scopeType === 'website' || $scopeType === 'websites') && $scopeCode !== null) {
                if (isset($this->websites[(int) $scopeCode]) && array_key_exists($path, $this->websites[(int) $scopeCode])) {
                    return $this->websites[(int) $scopeCode][$path];
                }
            }

            return $this->default[$path] ?? null;
        }

        public function isSetFlag($path, $scopeType = self::SCOPE_TYPE_DEFAULT, $scopeCode = null)
        {
            return (bool) (int) $this->getValue($path, $scopeType, $scopeCode);
        }
    }

    final class StubStore extends \Magento\Framework\DataObject
    {
        public function getId()
        {
            return $this->getData('store_id');
        }

        public function getName()
        {
            return $this->getData('name');
        }

        public function getBaseUrl($type = 'link', $secure = null)
        {
            return $this->getData('base_url');
        }

        public function getFrontendName()
        {
            return $this->getData('frontend_name');
        }

        public function getBaseCurrencyCode()
        {
            return $this->getData('base_currency_code');
        }
    }

    final class StubStoreManager implements \Magento\Store\Model\StoreManagerInterface
    {
        /** @var array<int, StubStore> */
        public $stores = [];

        /** @var int */
        public $current = 1;

        public function getStore($storeId = null)
        {
            $id = $storeId === null ? $this->current : (int) $storeId;
            if (!isset($this->stores[$id])) {
                throw new \Magento\Framework\Exception\NoSuchEntityException(__('The store that was requested was not found.'));
            }

            return $this->stores[$id];
        }

        public function getStores($withDefault = false, $codeKey = false)
        {
            return $this->stores;
        }

        public function getWebsite($websiteId = null)
        {
            return new \Magento\Framework\DataObject(['id' => 1]);
        }

        public function getDefaultStoreView()
        {
            return $this->stores[1] ?? null;
        }
    }

    final class StubEncryptor implements \Magento\Framework\Encryption\EncryptorInterface
    {
        public function getHash($password, $salt = false)
        {
            return hash('sha256', (string) $password);
        }

        public function hash($data)
        {
            return hash_hmac('sha256', (string) $data, 'stub');
        }

        public function validateHash($password, $hash)
        {
            return false;
        }

        public function isValidHash($password, $hash)
        {
            return false;
        }

        public function validateHashVersion($hash, $validateCount = false)
        {
            return false;
        }

        public function encrypt($data)
        {
            return '0:3:' . base64_encode((string) $data);
        }

        public function decrypt($data)
        {
            $data = (string) $data;

            return strpos($data, '0:3:') === 0 ? (string) base64_decode(substr($data, 4)) : '';
        }

        public function validateKey($key)
        {
            return true;
        }
    }

    final class StubLogger implements \Psr\Log\LoggerInterface
    {
        /** @var array<int, array{0: string, 1: string, 2: array<mixed>}> */
        public $lines = [];

        public function emergency($message, array $context = [])
        {
            $this->log('emergency', $message, $context);
        }

        public function alert($message, array $context = [])
        {
            $this->log('alert', $message, $context);
        }

        public function critical($message, array $context = [])
        {
            $this->log('critical', $message, $context);
        }

        public function error($message, array $context = [])
        {
            $this->log('error', $message, $context);
        }

        public function warning($message, array $context = [])
        {
            $this->log('warning', $message, $context);
        }

        public function notice($message, array $context = [])
        {
            $this->log('notice', $message, $context);
        }

        public function info($message, array $context = [])
        {
            $this->log('info', $message, $context);
        }

        public function debug($message, array $context = [])
        {
            $this->log('debug', $message, $context);
        }

        public function log($level, $message, array $context = [])
        {
            $this->lines[] = [(string) $level, (string) $message, $context];
        }

        public function text(): string
        {
            return implode("\n", array_map(static function (array $l): string {
                return $l[0] . ' ' . $l[1] . ' ' . json_encode($l[2]);
            }, $this->lines));
        }
    }

    final class StubProductMetadata implements \Magento\Framework\App\ProductMetadataInterface
    {
        public function getVersion()
        {
            return '2.4.8';
        }

        public function getEdition()
        {
            return 'Community';
        }

        public function getName()
        {
            return 'Magento';
        }
    }

    final class StubMessages implements \Magento\Framework\Message\ManagerInterface
    {
        /** @var array<int, array{0: string, 1: string}> */
        public $messages = [];

        public function addErrorMessage($message, $group = null)
        {
            $this->messages[] = ['error', (string) $message];

            return $this;
        }

        public function addSuccessMessage($message, $group = null)
        {
            $this->messages[] = ['success', (string) $message];

            return $this;
        }

        public function addNoticeMessage($message, $group = null)
        {
            $this->messages[] = ['notice', (string) $message];

            return $this;
        }
    }

    final class StubOrderManagement implements \Magento\Sales\Api\OrderManagementInterface
    {
        public function cancel($id)
        {
            $order = new \Magento\Sales\Model\Order();
            $resource = new \Magento\Sales\Model\ResourceModel\Order();
            $resource->load($order, (int) $id);
            if (!$order->getEntityId() || !$order->canInvoice()) {
                return false;
            }
            $order->cancel();
            $resource->save($order);

            return true;
        }
    }
}
