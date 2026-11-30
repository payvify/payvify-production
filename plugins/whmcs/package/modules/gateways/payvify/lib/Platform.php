<?php
/**
 * Payvify crypto payments for WHMCS.
 *
 * @author    Payvify
 * @copyright 2026 Payvify
 * @license   MIT License. Copyright (c) 2026 Payvify. See LICENSE.txt in this folder's parent.
 * @link      https://payvify.io/integrations/whmcs
 */
namespace Payvify\Whmcs;

if (!defined('WHMCS')) {
    die('This file cannot be accessed directly');
}

/**
 * Everything the module asks of WHMCS, in one place: the gateway settings,
 * invoices, currencies, recording payments and writing logs. The rest of the
 * module never calls WHMCS directly.
 */
final class Platform
{
    const MODULE = 'payvify';

    /** Invoice statuses a payment may be recorded for. */
    const PAYABLE_STATUSES = array('Unpaid', 'Payment Pending');

    /** @var array */
    private $params;

    /** @var Settings */
    private $settings;

    /** @var array|null */
    private $currencyCache = null;

    /**
     * @param array $params getGatewayVariables('payvify')
     * @param Settings $settings
     */
    public function __construct(array $params, Settings $settings)
    {
        $this->params = $params;
        $this->settings = $settings;
    }

    /**
     * The saved gateway settings, as WHMCS hands them to callbacks.
     *
     * @return array empty when the module is not activated
     */
    public static function gatewayParams()
    {
        if (!function_exists('getGatewayVariables')) {
            $file = self::rootDir() . '/includes/gatewayfunctions.php';
            if (is_file($file)) {
                require_once $file;
            }
        }
        if (!function_exists('getGatewayVariables')) {
            return array();
        }
        try {
            $params = getGatewayVariables(self::MODULE);
        } catch (\Throwable $e) {
            // WHMCS throws for a module that is uploaded but not activated.
            return array();
        }

        return is_array($params) ? $params : array();
    }

    /**
     * @return string the WHMCS root folder
     */
    public static function rootDir()
    {
        return defined('ROOTDIR') ? (string) ROOTDIR : dirname(__DIR__, 4);
    }

    /**
     * The Capsule class WHMCS provides (Laravel's query builder).
     *
     * @return string class name
     */
    public static function db()
    {
        if (class_exists('WHMCS\\Database\\Capsule')) {
            return 'WHMCS\\Database\\Capsule';
        }
        if (class_exists('Illuminate\\Database\\Capsule\\Manager')) {
            return 'Illuminate\\Database\\Capsule\\Manager';
        }
        throw new \RuntimeException('The WHMCS database layer (Capsule) is not available.');
    }

    /**
     * @return Settings
     */
    public function settings()
    {
        return $this->settings;
    }

    // ------------------------------------------------------------------
    // Site
    // ------------------------------------------------------------------

    /**
     * @return string the WHMCS System URL with a trailing slash, or ""
     */
    public function systemUrl()
    {
        $url = isset($this->params['systemurl']) && is_string($this->params['systemurl']) ? trim($this->params['systemurl']) : '';
        if ($url === '') {
            $url = trim(self::configValue('SystemURL'));
        }

        return $url === '' ? '' : rtrim($url, '/') . '/';
    }

    /**
     * @return string
     */
    public function companyName()
    {
        $name = isset($this->params['companyname']) && is_scalar($this->params['companyname']) ? (string) $this->params['companyname'] : '';
        if (trim($name) === '') {
            $name = self::configValue('CompanyName');
        }

        return Settings::cleanText(html_entity_decode($name, ENT_QUOTES, 'UTF-8'), 120);
    }

    /**
     * @return string
     */
    public function whmcsVersion()
    {
        $version = isset($this->params['whmcsVersion']) && is_scalar($this->params['whmcsVersion']) ? (string) $this->params['whmcsVersion'] : '';
        if ($version === '') {
            $version = self::configValue('Version');
        }

        return Settings::cleanText($version, 40);
    }

    /**
     * @return string the address Payvify sends webhooks to
     */
    public function callbackUrl()
    {
        return $this->systemUrl() . 'modules/gateways/callback/' . self::MODULE . '.php';
    }

    /**
     * @return string the address the Pay now form posts to
     */
    public function payUrl()
    {
        return $this->systemUrl() . 'modules/gateways/' . self::MODULE . '/pay.php';
    }

    /**
     * @param int $invoiceId
     * @param string $token
     *
     * @return string where Payvify sends the customer back to (success_url)
     */
    public function returnUrl($invoiceId, $token)
    {
        return $this->systemUrl() . 'modules/gateways/' . self::MODULE . '/return.php?invoiceid=' . (int) $invoiceId . '&token=' . rawurlencode((string) $token);
    }

    /**
     * @param int $invoiceId
     *
     * @return string
     */
    public function invoiceUrl($invoiceId)
    {
        return $this->systemUrl() . 'viewinvoice.php?id=' . (int) $invoiceId;
    }

    /**
     * @return string
     */
    public function invoicesUrl()
    {
        return $this->systemUrl() . 'clientarea.php?action=invoices';
    }

    /**
     * A WHMCS setting (tblconfiguration), "" when it cannot be read.
     *
     * @param string $name
     *
     * @return string
     */
    public static function configValue($name)
    {
        try {
            if (class_exists('WHMCS\\Config\\Setting')) {
                $value = \WHMCS\Config\Setting::getValue($name);
                if (is_scalar($value) && (string) $value !== '') {
                    return (string) $value;
                }
            }
        } catch (\Throwable $e) {
            // Fall back to the table below.
        }
        try {
            $db = self::db();
            $value = $db::table('tblconfiguration')->where('setting', (string) $name)->value('value');

            return is_scalar($value) ? (string) $value : '';
        } catch (\Throwable $e) {
            return '';
        }
    }

    // ------------------------------------------------------------------
    // Invoices and currencies
    // ------------------------------------------------------------------

    /**
     * An invoice with its balance and currency.
     *
     * @param int $invoiceId
     *
     * @return array|null array('id', 'userid', 'status', 'total', 'balance', 'invoicenum',
     *                    'paymentmethod', 'currency' => array|null)
     */
    public function invoice($invoiceId)
    {
        $invoiceId = (int) $invoiceId;
        if ($invoiceId <= 0) {
            return null;
        }
        $db = self::db();
        $row = $db::table('tblinvoices')->where('id', $invoiceId)->first();
        if (!$row) {
            return null;
        }
        $row = is_array($row) ? $row : get_object_vars($row);
        $total = isset($row['total']) ? (float) $row['total'] : 0.0;
        $status = isset($row['status']) ? (string) $row['status'] : '';
        $userId = isset($row['userid']) ? (int) $row['userid'] : 0;

        // WHMCS computes the balance (total less payments and credit) itself.
        $balance = null;
        if (function_exists('localAPI')) {
            try {
                $result = localAPI('GetInvoice', array('invoiceid' => $invoiceId));
                if (is_array($result) && isset($result['result']) && $result['result'] === 'success') {
                    if (isset($result['balance']) && is_numeric($result['balance'])) {
                        $balance = (float) $result['balance'];
                    }
                    if (isset($result['status']) && is_string($result['status']) && $result['status'] !== '') {
                        $status = $result['status'];
                    }
                }
            } catch (\Throwable $e) {
                $balance = null;
            }
        }
        if ($balance === null) {
            $paid = (float) $db::table('tblaccounts')->where('invoiceid', $invoiceId)->sum('amountin')
                - (float) $db::table('tblaccounts')->where('invoiceid', $invoiceId)->sum('amountout');
            $balance = $total - $paid;
        }

        return array(
            'id' => $invoiceId,
            'userid' => $userId,
            'status' => $status,
            'total' => Money::round($total),
            'balance' => Money::round($balance),
            'invoicenum' => isset($row['invoicenum']) && is_scalar($row['invoicenum']) ? Settings::cleanText($row['invoicenum'], 64) : '',
            'paymentmethod' => isset($row['paymentmethod']) ? (string) $row['paymentmethod'] : '',
            'currency' => $this->clientCurrency($userId),
        );
    }

    /**
     * @param int $invoiceId
     *
     * @return bool
     */
    public function invoiceExists($invoiceId)
    {
        $db = self::db();

        return (int) $db::table('tblinvoices')->where('id', (int) $invoiceId)->count() > 0;
    }

    /**
     * The currencies set up in Configuration > System Settings > Currencies.
     *
     * @return array[] list of array('id' => int, 'code' => 'USD', 'rate' => float, 'default' => bool)
     */
    public function currencies()
    {
        if ($this->currencyCache !== null) {
            return $this->currencyCache;
        }
        $db = self::db();
        $out = array();
        foreach ($db::table('tblcurrencies')->get() as $row) {
            $row = is_array($row) ? $row : get_object_vars($row);
            $out[] = array(
                'id' => isset($row['id']) ? (int) $row['id'] : 0,
                'code' => isset($row['code']) ? strtoupper(trim((string) $row['code'])) : '',
                'rate' => isset($row['rate']) ? (float) $row['rate'] : 0.0,
                'default' => isset($row['default']) && (int) $row['default'] === 1,
            );
        }
        $this->currencyCache = $out;

        return $out;
    }

    /**
     * Invoices are in the client's currency; 0 means the default one.
     *
     * @param int $userId
     *
     * @return array|null
     */
    public function clientCurrency($userId)
    {
        $currencies = $this->currencies();
        $currencyId = 0;
        if ((int) $userId > 0) {
            $db = self::db();
            $currencyId = (int) $db::table('tblclients')->where('id', (int) $userId)->value('currency');
        }
        foreach ($currencies as $currency) {
            if ($currencyId > 0 && $currency['id'] === $currencyId) {
                return $currency;
            }
        }
        foreach ($currencies as $currency) {
            if ($currency['default']) {
                return $currency;
            }
        }

        return null;
    }

    /**
     * @param string $txHash
     *
     * @return bool true when WHMCS already has a transaction with this id
     */
    public function transactionExists($txHash)
    {
        $db = self::db();

        return (int) $db::table('tblaccounts')->where('transid', (string) $txHash)->count() > 0;
    }

    // ------------------------------------------------------------------
    // Recording payments (gateway callback helpers)
    // ------------------------------------------------------------------

    /**
     * checkCbInvoiceID() stops the script when the invoice does not exist; the
     * answer is then a 400, so Payvify reports the problem.
     *
     * @param int $invoiceId
     *
     * @return int
     */
    public function checkCallbackInvoice($invoiceId)
    {
        $this->requireInvoiceFunctions();
        if (!function_exists('checkCbInvoiceID')) {
            return (int) $invoiceId;
        }
        self::setHttpStatus(400);
        $checked = checkCbInvoiceID((int) $invoiceId, $this->gatewayName());
        self::setHttpStatus(200);

        return (int) $checked;
    }

    /**
     * checkCbTransID() stops the script when the transaction id is already recorded.
     *
     * @param string $txHash
     */
    public function checkCallbackTransaction($txHash)
    {
        $this->requireInvoiceFunctions();
        if (function_exists('checkCbTransID')) {
            checkCbTransID((string) $txHash);
        }
    }

    /**
     * Records a payment on an invoice, in the invoice's currency.
     *
     * @param int $invoiceId
     * @param string $txHash
     * @param float $amount
     *
     * @return bool
     */
    public function addPayment($invoiceId, $txHash, $amount)
    {
        $this->requireInvoiceFunctions();
        if (!function_exists('addInvoicePayment')) {
            throw new \RuntimeException('addInvoicePayment() is not available.');
        }
        $result = addInvoicePayment((int) $invoiceId, (string) $txHash, Money::round($amount), 0, self::MODULE);

        return $result !== false;
    }

    /**
     * @return string the gateway's display name, as the WHMCS gateway log expects
     */
    public function gatewayName()
    {
        return isset($this->params['name']) && is_string($this->params['name']) && $this->params['name'] !== ''
            ? $this->params['name']
            : self::MODULE;
    }

    // ------------------------------------------------------------------
    // Logs
    // ------------------------------------------------------------------

    /**
     * Billing > Gateway Log.
     *
     * @param array|string $data
     * @param string $status
     */
    public function logGateway($data, $status)
    {
        $this->requireGatewayFunctions();
        if (function_exists('logTransaction')) {
            logTransaction($this->gatewayName(), $data, (string) $status);
        }
    }

    /**
     * Utilities > Logs > Activity Log (the module's equivalent of an order note).
     *
     * @param string $message
     * @param int $userId
     */
    public function logActivity($message, $userId = 0)
    {
        if (function_exists('logActivity')) {
            logActivity((string) $message, (int) $userId);
        }
    }

    /**
     * Module Log, only when "Debug log" is on. The key and the secret are never
     * part of the data; they are also passed to WHMCS for masking.
     *
     * @param string $action
     * @param mixed $request
     * @param mixed $response
     */
    public function debug($action, $request, $response = '')
    {
        if (!$this->settings->debug || !function_exists('logModuleCall')) {
            return;
        }
        logModuleCall(
            self::MODULE,
            (string) $action,
            is_string($request) ? $request : self::json($request),
            is_string($response) ? $response : self::json($response),
            '',
            $this->settings->secrets()
        );
    }

    /**
     * A logger for ApiClient: request and response summaries, without headers.
     *
     * @return callable|null
     */
    public function apiLogger()
    {
        if (!$this->settings->debug) {
            return null;
        }
        $platform = $this;

        return function ($action, array $request, array $response) use ($platform) {
            $platform->debug($action, $request, array(
                'http_status' => $response['status'],
                'error' => $response['error'],
                'network_error' => $response['network_error'],
                'body' => $response['data'],
            ));
        };
    }

    /**
     * @param int $status
     */
    public static function setHttpStatus($status)
    {
        if (PHP_SAPI !== 'cli' && !headers_sent()) {
            http_response_code((int) $status);
        }
    }

    /**
     * @param mixed $value
     *
     * @return string
     */
    public static function json($value)
    {
        $json = json_encode($value, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT);

        return $json === false ? '' : $json;
    }

    private function requireInvoiceFunctions()
    {
        if (!function_exists('addInvoicePayment')) {
            $file = self::rootDir() . '/includes/invoicefunctions.php';
            if (is_file($file)) {
                require_once $file;
            }
        }
    }

    private function requireGatewayFunctions()
    {
        if (!function_exists('logTransaction')) {
            $file = self::rootDir() . '/includes/gatewayfunctions.php';
            if (is_file($file)) {
                require_once $file;
            }
        }
    }
}
