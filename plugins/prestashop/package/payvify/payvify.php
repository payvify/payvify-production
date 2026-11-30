<?php
/**
 * Payvify crypto payments for PrestaShop 1.7.8, 8 and 9.
 *
 * Customers pay with USDC, USDT, Bitcoin, Ethereum, Solana and other coins on
 * the Payvify payment page; the payment goes straight to the merchant's own
 * wallet. Orders move to "Payment accepted" when Payvify confirms the payment.
 *
 * @author    Payvify
 * @copyright 2026 Payvify
 * @license   MIT License. Copyright (c) 2026 Payvify. See LICENSE.md in this module.
 * @link      https://payvify.io/integrations/prestashop
 */
use PrestaShop\PrestaShop\Core\Payment\PaymentOption;

if (!defined('_PS_VERSION_')) {
    exit;
}

require_once __DIR__ . '/classes/PayvifyRails.php';
require_once __DIR__ . '/classes/PayvifySettings.php';
require_once __DIR__ . '/classes/PayvifyWebhookVerifier.php';
require_once __DIR__ . '/classes/PayvifyAmount.php';
require_once __DIR__ . '/classes/PayvifyApiClient.php';
require_once __DIR__ . '/classes/PayvifyLogger.php';
require_once __DIR__ . '/classes/PayvifyOrderStore.php';
require_once __DIR__ . '/classes/PayvifyShop.php';
require_once __DIR__ . '/classes/PayvifyPaymentProcessor.php';
require_once __DIR__ . '/classes/PayvifyCheckout.php';

class Payvify extends PaymentModule
{
    const VERSION = '1.0.0';

    /** Settings removed on uninstall. The order status id is kept so a reinstall reuses it. */
    const SETTING_KEYS = array(
        'PAYVIFY_ENABLED',
        'PAYVIFY_TITLE',
        'PAYVIFY_DESCRIPTION',
        'PAYVIFY_API_KEY',
        'PAYVIFY_WEBHOOK_SECRET',
        'PAYVIFY_API_BASE',
        'PAYVIFY_COINS',
        'PAYVIFY_DEBUG',
        'PAYVIFY_CRON_TOKEN',
        'PAYVIFY_SIGNING_KEY',
        'PAYVIFY_LAST_POLL_AT',
        'PAYVIFY_LAST_POLL_RESULT',
    );

    /** @var array|null */
    private $services;

    public function __construct()
    {
        $this->name = 'payvify';
        $this->tab = 'payments_gateways';
        $this->version = self::VERSION;
        $this->author = 'Payvify';
        $this->need_instance = 0;
        $this->ps_versions_compliancy = array('min' => '1.7.8.0', 'max' => _PS_VERSION_);
        $this->bootstrap = true;
        $this->controllers = array('redirect', 'webhook', 'return', 'cron');
        $this->currencies = true;
        $this->currencies_mode = 'checkbox';

        parent::__construct();

        $this->displayName = $this->l('Payvify crypto payments');
        $this->description = $this->l('Accept USDC, USDT, Bitcoin, Ethereum, Solana and other coins. Customers pay straight into your own wallet and orders update automatically.');
        $this->confirmUninstall = $this->l('Uninstall Payvify? Your settings are removed. Orders, Payvify payment records and the "Awaiting Payvify payment" status are kept.');
    }

    // ------------------------------------------------------------------
    // Install
    // ------------------------------------------------------------------

    public function install()
    {
        if (!function_exists('curl_init')) {
            $this->_errors[] = $this->l('Payvify needs the PHP cURL extension. Ask your host to enable it, then install the module again.');

            return false;
        }
        if (!parent::install()) {
            return false;
        }
        $store = new PayvifyOrderStore();
        if (!$store->install()) {
            $this->_errors[] = $this->l('The Payvify tables could not be created.');

            return false;
        }
        if (!$this->installOrderState()) {
            $this->_errors[] = $this->l('The "Awaiting Payvify payment" order status could not be created.');

            return false;
        }
        $this->installDefaults();

        foreach (array('paymentOptions', 'displayPaymentReturn', 'displayAdminOrderMainBottom', 'displayOrderDetail', 'actionCronJob') as $hook) {
            if (!$this->registerHook($hook)) {
                return false;
            }
        }

        return true;
    }

    public function uninstall()
    {
        foreach (self::SETTING_KEYS as $key) {
            Configuration::deleteByName($key);
        }

        return parent::uninstall();
    }

    /**
     * Creates the "Awaiting Payvify payment" status once and reuses it on later installs.
     *
     * @return bool
     */
    private function installOrderState()
    {
        $id = (int) Configuration::getGlobalValue('PAYVIFY_OS_AWAITING');
        if ($id > 0) {
            $state = new OrderState($id);
            if (Validate::isLoadedObject($state) && !$state->deleted) {
                return true;
            }
        }
        $existing = (int) Db::getInstance()->getValue(
            'SELECT `id_order_state` FROM `' . _DB_PREFIX_ . 'order_state` WHERE `module_name` = \'' . pSQL($this->name) . '\' AND `deleted` = 0 ORDER BY `id_order_state` ASC',
            false
        );
        if ($existing > 0) {
            return Configuration::updateGlobalValue('PAYVIFY_OS_AWAITING', $existing);
        }

        $state = new OrderState();
        $state->name = array();
        foreach (Language::getLanguages(false) as $language) {
            $state->name[(int) $language['id_lang']] = 'Awaiting Payvify payment';
        }
        $state->module_name = $this->name;
        $state->color = '#4169E1';
        $state->send_email = false;
        $state->invoice = false;
        $state->logable = false;
        $state->shipped = false;
        $state->delivery = false;
        $state->paid = false;
        $state->hidden = false;
        $state->pdf_invoice = false;
        $state->pdf_delivery = false;
        $state->unremovable = true;
        $state->deleted = false;
        if (!$state->add()) {
            return false;
        }
        $icon = __DIR__ . '/views/img/order-state.gif';
        if (defined('_PS_ORDER_STATE_IMG_DIR_') && is_file($icon) && is_dir(_PS_ORDER_STATE_IMG_DIR_)) {
            @copy($icon, _PS_ORDER_STATE_IMG_DIR_ . (int) $state->id . '.gif');
        }

        return Configuration::updateGlobalValue('PAYVIFY_OS_AWAITING', (int) $state->id);
    }

    private function installDefaults()
    {
        $titles = array();
        $descriptions = array();
        foreach (Language::getLanguages(false) as $language) {
            $titles[(int) $language['id_lang']] = PayvifySettings::DEFAULT_TITLE;
            $descriptions[(int) $language['id_lang']] = PayvifySettings::DEFAULT_DESCRIPTION;
        }
        $defaults = array(
            'PAYVIFY_ENABLED' => '1',
            'PAYVIFY_API_BASE' => PayvifySettings::DEFAULT_API_BASE,
            'PAYVIFY_COINS' => PayvifyRails::CUSTOMER_CHOICE,
            'PAYVIFY_DEBUG' => '0',
        );
        foreach ($defaults as $key => $value) {
            if (Configuration::get($key) === false) {
                Configuration::updateValue($key, $value);
            }
        }
        if (!Configuration::get('PAYVIFY_TITLE', (int) Configuration::get('PS_LANG_DEFAULT'))) {
            Configuration::updateValue('PAYVIFY_TITLE', $titles);
            Configuration::updateValue('PAYVIFY_DESCRIPTION', $descriptions);
        }
        if (!Configuration::get('PAYVIFY_CRON_TOKEN')) {
            Configuration::updateValue('PAYVIFY_CRON_TOKEN', self::randomHex(16));
        }
        if (!Configuration::get('PAYVIFY_SIGNING_KEY')) {
            Configuration::updateValue('PAYVIFY_SIGNING_KEY', self::randomHex(32));
        }
    }

    // ------------------------------------------------------------------
    // Services
    // ------------------------------------------------------------------

    /**
     * @return array store, shop, logger, client (null until the Payvify URL is valid),
     *               processor, checkout (null until the Payvify URL is valid), api_base
     */
    public function services()
    {
        if ($this->services !== null) {
            return $this->services;
        }
        $base = PayvifySettings::normalizeApiBase((string) Configuration::get('PAYVIFY_API_BASE'));
        $logger = new PayvifyLogger((bool) Configuration::get('PAYVIFY_DEBUG'));
        $store = new PayvifyOrderStore();
        $shop = new PayvifyShop((int) Configuration::get('PAYVIFY_OS_AWAITING'));
        $client = $base !== null
            ? new PayvifyApiClient($base, (string) Configuration::get('PAYVIFY_API_KEY'), 'Payvify-PrestaShop/' . self::VERSION)
            : null;
        $processor = new PayvifyPaymentProcessor(
            (string) Configuration::get('PAYVIFY_WEBHOOK_SECRET'),
            (string) $base,
            $store,
            $shop,
            $logger,
            $client
        );
        $checkout = $client !== null
            ? new PayvifyCheckout($this, $this->coinsSetting(), (string) $base, $store, $shop, $client, $processor, $logger)
            : null;
        $this->services = array(
            'api_base' => (string) $base,
            'store' => $store,
            'shop' => $shop,
            'logger' => $logger,
            'client' => $client,
            'processor' => $processor,
            'checkout' => $checkout,
        );

        return $this->services;
    }

    /**
     * Runs the status check of recent invoices (cron URL, Cron tasks manager).
     *
     * @return array summary
     */
    public function runPoll()
    {
        $services = $this->services();
        $store = $services['store'];
        if (!$store->lock('poll', 0)) {
            return array('skipped' => 'A status check is already running.');
        }
        try {
            if (function_exists('set_time_limit')) {
                @set_time_limit(90);
            }
            $summary = $services['processor']->pollRecent(20, 45);
            Configuration::updateValue('PAYVIFY_LAST_POLL_AT', gmdate('Y-m-d H:i:s'));
            Configuration::updateValue('PAYVIFY_LAST_POLL_RESULT', json_encode($summary));

            return $summary;
        } finally {
            $store->unlock('poll');
        }
    }

    // ------------------------------------------------------------------
    // Links and tokens (also used by PayvifyCheckout)
    // ------------------------------------------------------------------

    public function webhookUrl()
    {
        return $this->context->link->getModuleLink($this->name, 'webhook', array(), true);
    }

    /**
     * @param Order $order
     *
     * @return string the success_url sent to Payvify (no secure key in it)
     */
    public function returnUrl($order)
    {
        return $this->context->link->getModuleLink(
            $this->name,
            'return',
            array('id_order' => (int) $order->id, 'token' => $this->orderToken('return', $order)),
            true,
            (int) $order->id_lang
        );
    }

    /**
     * @param Order $order
     *
     * @return string link that starts or resumes the payment of an order awaiting payment
     */
    public function payUrl($order)
    {
        return $this->context->link->getModuleLink(
            $this->name,
            'redirect',
            array('id_order' => (int) $order->id, 'token' => $this->orderToken('pay', $order)),
            true
        );
    }

    public function cronUrl()
    {
        return $this->context->link->getModuleLink($this->name, 'cron', array('token' => (string) Configuration::get('PAYVIFY_CRON_TOKEN')), true);
    }

    /**
     * @param Order $order
     *
     * @return string the order confirmation page, as PrestaShop's own payment modules build it
     */
    public function confirmationUrl($order)
    {
        return $this->context->link->getPageLink(
            'order-confirmation',
            true,
            (int) $order->id_lang,
            array(
                'id_cart' => (int) $order->id_cart,
                'id_module' => (int) $this->id,
                'id_order' => (int) $order->id,
                'key' => $order->secure_key,
            )
        );
    }

    /**
     * Token for customer links of one order, so they cannot be guessed for another order.
     *
     * @param string $purpose pay or return
     * @param Order $order
     *
     * @return string
     */
    public function orderToken($purpose, $order)
    {
        $key = (string) Configuration::get('PAYVIFY_SIGNING_KEY');
        if ($key === '') {
            $key = self::randomHex(32);
            Configuration::updateValue('PAYVIFY_SIGNING_KEY', $key);
        }

        return substr(hash_hmac('sha256', $purpose . '|' . (int) $order->id . '|' . (string) $order->secure_key, $key), 0, 40);
    }

    /**
     * @param string $purpose
     * @param Order $order
     * @param mixed $token
     *
     * @return bool
     */
    public function isValidOrderToken($purpose, $order, $token)
    {
        return is_string($token) && $token !== '' && hash_equals($this->orderToken($purpose, $order), $token);
    }

    public function shopName()
    {
        $name = (string) Configuration::get('PS_SHOP_NAME');

        return $name !== '' ? $name : Tools::getShopDomain(false);
    }

    public function storeUrl()
    {
        return $this->context->shop->getBaseURL(true);
    }

    public function platformVersion()
    {
        return _PS_VERSION_;
    }

    public function pluginVersion()
    {
        return self::VERSION;
    }

    // ------------------------------------------------------------------
    // Availability
    // ------------------------------------------------------------------

    /**
     * @return string customer choice or one "network:COIN" pair
     */
    public function coinsSetting()
    {
        $coins = (string) Configuration::get('PAYVIFY_COINS');

        return PayvifyRails::isValidChoice($coins) ? $coins : PayvifyRails::CUSTOMER_CHOICE;
    }

    /**
     * @return string[] codes of what is missing before the payment option can be shown:
     *                  disabled, api_key, webhook_secret, api_base, order_state
     */
    public function setupProblems()
    {
        $problems = array();
        if (!Configuration::get('PAYVIFY_ENABLED')) {
            $problems[] = 'disabled';
        }
        if (!PayvifySettings::isValidApiKey((string) Configuration::get('PAYVIFY_API_KEY'))) {
            $problems[] = 'api_key';
        }
        if (!PayvifySettings::isValidWebhookSecret((string) Configuration::get('PAYVIFY_WEBHOOK_SECRET'))) {
            $problems[] = 'webhook_secret';
        }
        if (PayvifySettings::normalizeApiBase((string) Configuration::get('PAYVIFY_API_BASE')) === null) {
            $problems[] = 'api_base';
        }
        if ((int) Configuration::get('PAYVIFY_OS_AWAITING') <= 0) {
            $problems[] = 'order_state';
        }

        return $problems;
    }

    /**
     * @param Cart $cart
     *
     * @return bool
     */
    public function isAvailableForCart($cart)
    {
        if (!$this->active || $this->setupProblems()) {
            return false;
        }
        if (!$this->checkCurrency($cart)) {
            return false;
        }
        $currency = new Currency((int) $cart->id_currency);
        if (!Validate::isLoadedObject($currency)) {
            return false;
        }
        if (PayvifyAmount::isNativeCurrency($currency->iso_code)) {
            return true;
        }
        $services = $this->services();

        return $services['shop']->usdRate((int) $currency->id, (int) $this->context->shop->id) !== null;
    }

    /**
     * The currency restrictions set in Payment > Preferences.
     *
     * @param Cart $cart
     *
     * @return bool
     */
    public function checkCurrency($cart)
    {
        $allowed = $this->getCurrency((int) $cart->id_currency);
        if (!is_array($allowed)) {
            return false;
        }
        foreach ($allowed as $currency) {
            if ((int) $currency['id_currency'] === (int) $cart->id_currency) {
                return true;
            }
        }

        return false;
    }

    /**
     * Active shop currencies Payvify cannot be offered in (no USD rate).
     *
     * @return string[] ISO codes
     */
    public function unconvertibleCurrencies()
    {
        $services = $this->services();
        $out = array();
        foreach (Currency::getCurrencies(false, true) as $currency) {
            $iso = strtoupper((string) $currency['iso_code']);
            if (PayvifyAmount::isNativeCurrency($iso)) {
                continue;
            }
            if ($services['shop']->usdRate((int) $currency['id_currency'], (int) $this->context->shop->id) === null) {
                $out[] = $iso;
            }
        }

        return $out;
    }

    // ------------------------------------------------------------------
    // Hooks
    // ------------------------------------------------------------------

    /**
     * @param array $params
     *
     * @return PaymentOption[]
     */
    public function hookPaymentOptions($params)
    {
        if (empty($params['cart']) || !($params['cart'] instanceof Cart) || !$this->isAvailableForCart($params['cart'])) {
            return array();
        }
        $idLang = (int) $this->context->language->id;
        $title = (string) Configuration::get('PAYVIFY_TITLE', $idLang);
        $description = (string) Configuration::get('PAYVIFY_DESCRIPTION', $idLang);
        $this->context->smarty->assign(array(
            'payvify_description' => $description !== '' ? $description : PayvifySettings::DEFAULT_DESCRIPTION,
        ));

        $option = new PaymentOption();
        $option->setModuleName($this->name)
            ->setCallToActionText($title !== '' ? $title : PayvifySettings::DEFAULT_TITLE)
            ->setAction($this->context->link->getModuleLink($this->name, 'redirect', array(), true))
            ->setAdditionalInformation($this->fetch('module:payvify/views/templates/hook/payment_option.tpl'));

        return array($option);
    }

    /**
     * Order confirmation page.
     *
     * @param array $params
     *
     * @return string
     */
    public function hookDisplayPaymentReturn($params)
    {
        $order = isset($params['order']) ? $params['order'] : null;
        if (!$this->active || !($order instanceof Order) || $order->module !== $this->name) {
            return '';
        }
        $this->context->smarty->assign($this->customerStatusVars($order));

        return $this->fetch('module:payvify/views/templates/hook/payment_return.tpl');
    }

    /**
     * Older name of the order confirmation hook.
     *
     * @param array $params
     *
     * @return string
     */
    public function hookPaymentReturn($params)
    {
        return $this->hookDisplayPaymentReturn($params);
    }

    /**
     * Customer account > Order history > order details.
     *
     * @param array $params
     *
     * @return string
     */
    public function hookDisplayOrderDetail($params)
    {
        $order = isset($params['order']) ? $params['order'] : null;
        if (!$this->active || !($order instanceof Order) || $order->module !== $this->name) {
            return '';
        }
        $vars = $this->customerStatusVars($order);
        if ($vars['payvify_status'] !== 'awaiting') {
            return '';
        }
        $this->context->smarty->assign($vars);

        return $this->fetch('module:payvify/views/templates/hook/order_detail.tpl');
    }

    /**
     * Payvify panel on the order page in the back office. Opening an order that
     * still waits for payment also asks Payvify for its status (at most once a minute).
     *
     * @param array $params
     *
     * @return string
     */
    public function hookDisplayAdminOrderMainBottom($params)
    {
        $idOrder = isset($params['id_order']) ? (int) $params['id_order'] : 0;
        $order = $idOrder > 0 ? new Order($idOrder) : null;
        if (!$order || !Validate::isLoadedObject($order) || $order->module !== $this->name) {
            return '';
        }
        $services = $this->services();
        if ($services['shop']->isAwaiting($order)) {
            // One quick request at most, so a slow answer never holds the order page for long.
            $services['processor']->checkOrder($idOrder, 5, 60, 1);
            $order = new Order($idOrder);
        }

        $invoices = array();
        foreach ($services['store']->listForOrder($idOrder) as $row) {
            $txHash = (string) $row['tx_hash'];
            $invoices[] = array(
                'invoice_id' => (string) $row['invoice_id'],
                'status' => (string) $row['status'],
                'amount' => PayvifyAmount::format($row['amount']) . ' ' . $row['amount_currency'],
                'converted' => $row['amount_currency'] !== $row['order_currency'],
                'order_amount' => PayvifyAmount::format($row['order_total']) . ' ' . $row['order_currency'],
                'rate' => rtrim(rtrim(number_format((float) $row['rate'], 10, '.', ''), '0'), '.'),
                'paid_with' => trim($row['pay_amount'] . ' ' . $row['pay_currency']),
                'network_name' => $row['network'] !== '' ? PayvifyRails::networkName($row['network']) : '',
                'tx_hash' => $txHash,
                'tx_short' => strlen($txHash) > 20 ? substr($txHash, 0, 10) . '...' . substr($txHash, -8) : $txHash,
                'tx_url' => PayvifyRails::explorerTxUrl($row['network'], $txHash),
                'created_at' => (string) $row['created_at'],
                'expires_at' => (string) $row['expires_at'],
            );
        }
        $notes = array();
        $reviews = 0;
        foreach ($services['store']->notesForOrder($idOrder) as $note) {
            $notes[] = array('kind' => (string) $note['kind'], 'message' => (string) $note['message'], 'created_at' => (string) $note['created_at']);
            if ($note['kind'] === 'review') {
                ++$reviews;
            }
        }
        $awaiting = $services['shop']->isAwaiting($order);
        $this->context->smarty->assign(array(
            'payvify_invoices' => $invoices,
            'payvify_notes' => $notes,
            'payvify_review_count' => $reviews,
            'payvify_awaiting' => $awaiting,
            'payvify_pay_url' => $awaiting ? $this->payUrl($order) : '',
            'payvify_dashboard_url' => $services['api_base'] !== '' ? $services['api_base'] . '/dashboard/payments' : '',
        ));

        return $this->fetch('module:payvify/views/templates/hook/admin_order.tpl');
    }

    /**
     * Called by PrestaShop's "Cron tasks manager" module when it is installed.
     */
    public function hookActionCronJob()
    {
        $this->runPoll();
    }

    /**
     * Frequency for the "Cron tasks manager" module: every hour.
     *
     * @return array
     */
    public function getCronFrequency()
    {
        return array('hour' => -1, 'day' => -1, 'month' => -1, 'day_of_week' => -1);
    }

    /**
     * @param Order $order
     *
     * @return array template variables for the customer pages
     */
    private function customerStatusVars($order)
    {
        $services = $this->services();
        $latest = $services['store']->latestForOrder((int) $order->id);
        if ($services['shop']->isPaid($order)) {
            $status = 'paid';
        } elseif ($services['shop']->isAwaiting($order)) {
            $status = $latest !== null && $latest['status'] === PayvifyOrderStore::STATUS_CONFIRMING ? 'confirming' : 'awaiting';
            if ($latest !== null && $latest['status'] === PayvifyOrderStore::STATUS_REVIEW) {
                $status = 'review';
            }
        } else {
            $status = 'other';
        }

        return array(
            'payvify_status' => $status,
            'payvify_reference' => (string) $order->reference,
            'payvify_pay_url' => $status === 'awaiting' || $status === 'confirming' ? $this->payUrl($order) : '',
            'payvify_contact_url' => $this->context->link->getPageLink('contact', true),
            'payvify_shop_name' => $this->shopName(),
        );
    }

    // ------------------------------------------------------------------
    // Settings page
    // ------------------------------------------------------------------

    public function getContent()
    {
        $output = '';
        if (!$this->canConfigure()) {
            return $this->displayError($this->l('You do not have permission to configure this module.'));
        }
        $isAction = Tools::isSubmit('submitPayvifySettings') || Tools::isSubmit('submitPayvifyTestConnection') || Tools::isSubmit('submitPayvifyNewCronToken');
        if ($isAction && !$this->isValidAdminToken()) {
            $output .= $this->displayError($this->l('The form expired. Reload the page and try again.'));
        } elseif (Tools::isSubmit('submitPayvifySettings')) {
            $output .= $this->saveSettings();
        } elseif (Tools::isSubmit('submitPayvifyTestConnection')) {
            $output .= $this->testConnectionMessage();
        } elseif (Tools::isSubmit('submitPayvifyNewCronToken')) {
            Configuration::updateValue('PAYVIFY_CRON_TOKEN', self::randomHex(16));
            $this->services = null;
            $output .= $this->displayConfirmation($this->l('A new cron link was created. Update your cron job with it; the old link no longer works.'));
        }

        return $output . $this->renderStatusPanel() . $this->renderSettingsForm();
    }

    /**
     * @return bool
     */
    private function canConfigure()
    {
        $employee = $this->context->employee;
        if (!$employee || !Validate::isLoadedObject($employee)) {
            return false;
        }

        return (bool) $this->getPermission('configure', $employee);
    }

    /**
     * Every action on the settings page must carry the back-office token of this page.
     *
     * @return bool
     */
    private function isValidAdminToken()
    {
        $token = Tools::getValue('token');

        return is_string($token) && $token !== '' && hash_equals(Tools::getAdminTokenLite('AdminModules'), $token);
    }

    /**
     * @return string HTML message
     */
    private function saveSettings()
    {
        $titles = array();
        $descriptions = array();
        foreach (Language::getLanguages(false) as $language) {
            $idLang = (int) $language['id_lang'];
            $titles[$idLang] = (string) Tools::getValue('PAYVIFY_TITLE_' . $idLang);
            $descriptions[$idLang] = (string) Tools::getValue('PAYVIFY_DESCRIPTION_' . $idLang);
        }
        $result = PayvifySettings::validate(
            array(
                'enabled' => Tools::getValue('PAYVIFY_ENABLED'),
                'debug' => Tools::getValue('PAYVIFY_DEBUG'),
                'api_key' => (string) Tools::getValue('PAYVIFY_API_KEY'),
                'webhook_secret' => (string) Tools::getValue('PAYVIFY_WEBHOOK_SECRET'),
                'api_base' => (string) Tools::getValue('PAYVIFY_API_BASE'),
                'coins' => (string) Tools::getValue('PAYVIFY_COINS'),
                'titles' => $titles,
                'descriptions' => $descriptions,
            ),
            array(
                'api_key' => (string) Configuration::get('PAYVIFY_API_KEY'),
                'webhook_secret' => (string) Configuration::get('PAYVIFY_WEBHOOK_SECRET'),
                'api_base' => (string) Configuration::get('PAYVIFY_API_BASE'),
                'coins' => $this->coinsSetting(),
            )
        );
        if ($result['errors']) {
            $messages = array();
            foreach ($result['errors'] as $code) {
                // l() returns HTML-escaped text, ready for displayError().
                $messages[] = $this->settingsErrorText($code);
            }

            return $this->displayError($messages);
        }
        $values = $result['values'];
        Configuration::updateValue('PAYVIFY_ENABLED', (string) $values['enabled']);
        Configuration::updateValue('PAYVIFY_DEBUG', (string) $values['debug']);
        Configuration::updateValue('PAYVIFY_API_KEY', $values['api_key']);
        Configuration::updateValue('PAYVIFY_WEBHOOK_SECRET', $values['webhook_secret']);
        Configuration::updateValue('PAYVIFY_API_BASE', $values['api_base']);
        Configuration::updateValue('PAYVIFY_COINS', $values['coins']);
        if ($values['titles']) {
            Configuration::updateValue('PAYVIFY_TITLE', $values['titles']);
        }
        if ($values['descriptions']) {
            Configuration::updateValue('PAYVIFY_DESCRIPTION', $values['descriptions']);
        }
        $this->services = null;

        return $this->displayConfirmation($this->l('Settings saved.'));
    }

    /**
     * @param string $code
     *
     * @return string
     */
    private function settingsErrorText($code)
    {
        switch ($code) {
            case 'api_key_format':
                return $this->l('The API key must start with pvf_live_ followed by 48 characters (0-9 and a-f). Copy it from Dashboard > Developers on payvify.io.');
            case 'webhook_secret_format':
                return $this->l('The webhook secret must start with whsec_ followed by 48 characters (0-9 and a-f). Copy it from Dashboard > Developers on payvify.io.');
            case 'api_base':
                return $this->l('The Payvify URL must be an https address without a path, for example https://payvify.io.');
            case 'coins':
                return $this->l('Choose an option from the "Coins offered" list.');
            default:
                return $this->l('A setting is not valid.');
        }
    }

    /**
     * @return string HTML message
     */
    private function testConnectionMessage()
    {
        $services = $this->services();
        if (!PayvifySettings::isValidApiKey((string) Configuration::get('PAYVIFY_API_KEY'))) {
            return $this->displayError($this->l('Save a valid API key first, then test the connection.'));
        }
        if ($services['client'] === null) {
            return $this->displayError($this->l('Save a valid Payvify URL first, then test the connection.'));
        }
        switch ($services['client']->testConnection()) {
            case 'valid':
                return $this->displayConfirmation($this->l('Connection works: Payvify accepted the API key.'));
            case 'invalid_key':
                return $this->displayError($this->l('Payvify refused the API key. Copy it again from Dashboard > Developers and save.'));
            case 'suspended':
                return $this->displayError($this->l('Payvify says this account is suspended. Contact Payvify support.'));
            default:
                return $this->displayError($this->l('Payvify could not be reached. Check the Payvify URL, and that this server can make outgoing HTTPS requests.'));
        }
    }

    /**
     * @return string HTML
     */
    private function renderStatusPanel()
    {
        $lastPoll = (string) Configuration::get('PAYVIFY_LAST_POLL_AT');
        $lastResult = json_decode((string) Configuration::get('PAYVIFY_LAST_POLL_RESULT'), true);
        $counts = array();
        foreach (array('checked', 'paid', 'expired', 'review', 'errors') as $key) {
            $counts[$key] = is_array($lastResult) && isset($lastResult[$key]) ? (int) $lastResult[$key] : 0;
        }
        $action = $this->context->link->getAdminLink('AdminModules', false)
            . '&configure=' . $this->name . '&tab_module=' . $this->tab . '&module_name=' . $this->name
            . '&token=' . Tools::getAdminTokenLite('AdminModules');
        $webhookUrl = $this->webhookUrl();
        $this->context->smarty->assign(array(
            'payvify_problems' => $this->setupProblems(),
            'payvify_unconvertible' => implode(', ', $this->unconvertibleCurrencies()),
            'payvify_webhook_url' => $webhookUrl,
            'payvify_webhook_is_https' => strpos($webhookUrl, 'https://') === 0,
            'payvify_cron_url' => $this->cronUrl(),
            'payvify_last_poll' => $lastPoll,
            'payvify_last_poll_counts' => $counts,
            'payvify_action_url' => $action,
            'payvify_version' => self::VERSION,
        ));

        return $this->fetch('module:payvify/views/templates/admin/configure.tpl');
    }

    /**
     * @return string HTML
     */
    private function renderSettingsForm()
    {
        $coinOptions = array(array('id' => PayvifyRails::CUSTOMER_CHOICE, 'name' => $this->l('Customer chooses on the Payvify payment page (every coin enabled on your store)')));
        foreach (PayvifyRails::pairs() as $key => $label) {
            // HelperForm prints option names as they are; l() output is already escaped.
            $coinOptions[] = array('id' => $key, 'name' => $this->l('Only') . ' ' . $this->escape($label));
        }
        $yesNo = array(
            array('id' => 'on', 'value' => 1, 'label' => $this->l('Yes')),
            array('id' => 'off', 'value' => 0, 'label' => $this->l('No')),
        );
        $keySaved = PayvifySettings::isValidApiKey((string) Configuration::get('PAYVIFY_API_KEY'));
        $secretSaved = PayvifySettings::isValidWebhookSecret((string) Configuration::get('PAYVIFY_WEBHOOK_SECRET'));

        $form = array(
            'form' => array(
                'legend' => array('title' => $this->l('Settings'), 'icon' => 'icon-cogs'),
                'input' => array(
                    array(
                        'type' => 'switch',
                        'label' => $this->l('Enabled'),
                        'name' => 'PAYVIFY_ENABLED',
                        'is_bool' => true,
                        'values' => $yesNo,
                        'desc' => $this->l('Show "Pay with crypto" at checkout once the API key and the webhook secret are saved.'),
                    ),
                    array(
                        'type' => 'text',
                        'label' => $this->l('Title shown at checkout'),
                        'name' => 'PAYVIFY_TITLE',
                        'lang' => true,
                        'maxlength' => PayvifySettings::TITLE_MAX,
                    ),
                    array(
                        'type' => 'textarea',
                        'label' => $this->l('Description'),
                        'name' => 'PAYVIFY_DESCRIPTION',
                        'lang' => true,
                        'rows' => 3,
                        'desc' => $this->l('Shown under the title when the customer selects the payment method.'),
                    ),
                    array(
                        'type' => 'password',
                        'label' => $this->l('API key'),
                        'name' => 'PAYVIFY_API_KEY',
                        'autocomplete' => false,
                        'desc' => ($keySaved ? $this->l('A key is saved. Leave this empty to keep it.') : $this->l('Starts with pvf_live_. Copy it from Dashboard > Developers on payvify.io.')),
                    ),
                    array(
                        'type' => 'password',
                        'label' => $this->l('Webhook secret'),
                        'name' => 'PAYVIFY_WEBHOOK_SECRET',
                        'autocomplete' => false,
                        'desc' => ($secretSaved ? $this->l('A secret is saved. Leave this empty to keep it.') : $this->l('Starts with whsec_. Copy it from Dashboard > Developers on payvify.io.')),
                    ),
                    array(
                        'type' => 'text',
                        'label' => $this->l('Payvify URL'),
                        'name' => 'PAYVIFY_API_BASE',
                        'desc' => $this->l('Keep https://payvify.io unless Payvify support tells you otherwise.'),
                    ),
                    array(
                        'type' => 'select',
                        'label' => $this->l('Coins offered'),
                        'name' => 'PAYVIFY_COINS',
                        'options' => array('query' => $coinOptions, 'id' => 'id', 'name' => 'name'),
                        'desc' => $this->l('With the first option the customer picks any coin that has a payout address in your Payvify store. Choose one pair to offer only that coin.'),
                    ),
                    array(
                        'type' => 'switch',
                        'label' => $this->l('Debug log'),
                        'name' => 'PAYVIFY_DEBUG',
                        'is_bool' => true,
                        'values' => $yesNo,
                        'desc' => $this->l('Writes each step to Advanced Parameters > Logs. Keys and secrets are never written. Leave it off unless you are tracking a problem.'),
                    ),
                ),
                'submit' => array('title' => $this->l('Save'), 'name' => 'submitPayvifySettings'),
            ),
        );

        $helper = new HelperForm();
        $helper->show_toolbar = false;
        $helper->module = $this;
        $helper->table = $this->table;
        $helper->identifier = $this->identifier;
        $helper->default_form_language = (int) Configuration::get('PS_LANG_DEFAULT');
        $helper->allow_employee_form_lang = (int) Configuration::get('PS_BO_ALLOW_EMPLOYEE_FORM_LANG');
        $helper->submit_action = 'submitPayvifySettings';
        $helper->currentIndex = $this->context->link->getAdminLink('AdminModules', false)
            . '&configure=' . $this->name . '&tab_module=' . $this->tab . '&module_name=' . $this->name;
        $helper->token = Tools::getAdminTokenLite('AdminModules');
        $helper->tpl_vars = array(
            'fields_value' => $this->settingsFormValues(),
            'languages' => $this->context->controller->getLanguages(),
            'id_language' => (int) $this->context->language->id,
        );

        return $helper->generateForm(array($form));
    }

    /**
     * Values shown in the form. Posted values are shown back after an error,
     * except the two secrets, which are never sent to the browser.
     *
     * @return array
     */
    private function settingsFormValues()
    {
        $posted = Tools::isSubmit('submitPayvifySettings');
        $titles = array();
        $descriptions = array();
        foreach (Language::getLanguages(false) as $language) {
            $idLang = (int) $language['id_lang'];
            $titles[$idLang] = $posted ? (string) Tools::getValue('PAYVIFY_TITLE_' . $idLang) : (string) Configuration::get('PAYVIFY_TITLE', $idLang);
            $descriptions[$idLang] = $posted ? (string) Tools::getValue('PAYVIFY_DESCRIPTION_' . $idLang) : (string) Configuration::get('PAYVIFY_DESCRIPTION', $idLang);
        }

        return array(
            'PAYVIFY_ENABLED' => $posted ? (int) Tools::getValue('PAYVIFY_ENABLED') : (int) Configuration::get('PAYVIFY_ENABLED'),
            'PAYVIFY_TITLE' => $titles,
            'PAYVIFY_DESCRIPTION' => $descriptions,
            'PAYVIFY_API_KEY' => '',
            'PAYVIFY_WEBHOOK_SECRET' => '',
            'PAYVIFY_API_BASE' => $posted ? (string) Tools::getValue('PAYVIFY_API_BASE') : (string) Configuration::get('PAYVIFY_API_BASE'),
            'PAYVIFY_COINS' => $posted ? (string) Tools::getValue('PAYVIFY_COINS') : $this->coinsSetting(),
            'PAYVIFY_DEBUG' => $posted ? (int) Tools::getValue('PAYVIFY_DEBUG') : (int) Configuration::get('PAYVIFY_DEBUG'),
        );
    }

    /**
     * @param string $text
     *
     * @return string
     */
    public function escape($text)
    {
        return htmlspecialchars((string) $text, ENT_QUOTES, 'UTF-8');
    }

    /**
     * @param int $bytes
     *
     * @return string
     */
    private static function randomHex($bytes)
    {
        return bin2hex(random_bytes((int) $bytes));
    }
}
