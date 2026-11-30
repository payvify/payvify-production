<?php
/**
 * Test driver for the Payvify PrestaShop module, run INSIDE the throwaway
 * PrestaShop test container (never on a real shop: it changes settings,
 * carts, orders and passwords):
 *
 *   php /tmp/pv-ps-tests/driver.php <command> [json-args] [--admin]
 *
 * Prints one JSON object on stdout. Used by run-e2e.mjs.
 */
if (PHP_SAPI !== 'cli') {
    exit(1);
}
$argvList = $argv;
$admin = in_array('--admin', $argvList, true);
$argvList = array_values(array_filter($argvList, function ($a) { return $a !== '--admin'; }));
if ($admin) {
    define('_PS_ADMIN_DIR_', getenv('PS_ADMIN_DIR') ?: '/var/www/html/admin-pv');
}
require '/var/www/html/config/config.inc.php';

$context = Context::getContext();
if (!$context->link) {
    $context->link = new Link();
}
if (!$context->currency) {
    $context->currency = Currency::getDefaultCurrency();
}
if ($admin) {
    $context->employee = new Employee(1);
}

function out(array $data)
{
    echo json_encode($data, JSON_UNESCAPED_SLASHES), "\n";
    exit(0);
}

function fail($message)
{
    echo json_encode(array('error' => $message), JSON_UNESCAPED_SLASHES), "\n";
    exit(1);
}

function arg($i, $default = null)
{
    global $argvList;

    return isset($argvList[$i]) ? $argvList[$i] : $default;
}

function jsonArg($i)
{
    $raw = arg($i, '{}');
    $data = json_decode($raw, true);
    if (!is_array($data)) {
        fail('argument ' . $i . ' is not JSON');
    }

    return $data;
}

function module()
{
    $module = Module::getInstanceByName('payvify');
    if (!$module) {
        fail('module payvify not found');
    }

    return $module;
}

function orderDump($idOrder)
{
    $order = new Order((int) $idOrder);
    if (!Validate::isLoadedObject($order)) {
        fail('order not found');
    }
    $history = Db::getInstance()->executeS('SELECT id_order_state, date_add FROM ' . _DB_PREFIX_ . 'order_history WHERE id_order = ' . (int) $idOrder . ' ORDER BY id_order_history ASC');
    $payments = array();
    foreach ($order->getOrderPaymentCollection() as $payment) {
        $payments[] = array('amount' => (float) $payment->amount, 'transaction_id' => (string) $payment->transaction_id, 'method' => (string) $payment->payment_method);
    }
    $rows = Db::getInstance()->executeS('SELECT * FROM ' . _DB_PREFIX_ . 'payvify_order WHERE id_order = ' . (int) $idOrder . ' ORDER BY id_payvify_order ASC');
    $notes = Db::getInstance()->executeS('SELECT kind, message FROM ' . _DB_PREFIX_ . 'payvify_note WHERE id_order = ' . (int) $idOrder . ' ORDER BY id_payvify_note ASC');
    $currency = new Currency((int) $order->id_currency);

    return array(
        'id_order' => (int) $order->id,
        'reference' => $order->reference,
        'id_cart' => (int) $order->id_cart,
        'module' => $order->module,
        'payment' => $order->payment,
        'current_state' => (int) $order->current_state,
        'awaiting_state' => (int) Configuration::get('PAYVIFY_OS_AWAITING'),
        'paid_state' => (int) Configuration::get('PS_OS_PAYMENT'),
        'canceled_state' => (int) Configuration::get('PS_OS_CANCELED'),
        'total_paid_tax_incl' => (float) $order->total_paid_tax_incl,
        'currency' => $currency->iso_code,
        'secure_key' => $order->secure_key,
        'history' => $history,
        'payments' => $payments,
        'invoices' => $rows,
        'notes' => $notes,
        'internal_note' => property_exists($order, 'note') ? (string) $order->note : null,
    );
}

$cmd = arg(1, '');
switch ($cmd) {
    case 'module-state':
        $installed = Module::isInstalled('payvify');
        $module = $installed ? Module::getInstanceByName('payvify') : null;
        $hooks = array();
        if ($module) {
            foreach (array('paymentOptions', 'displayPaymentReturn', 'displayAdminOrderMainBottom', 'displayOrderDetail', 'actionCronJob') as $hook) {
                $hooks[$hook] = (bool) $module->isRegisteredInHook($hook);
            }
        }
        $state = new OrderState((int) Configuration::get('PAYVIFY_OS_AWAITING'), (int) Configuration::get('PS_LANG_DEFAULT'));
        $tables = Db::getInstance()->executeS("SHOW TABLES LIKE '" . _DB_PREFIX_ . "payvify_%'");
        $currencyIds = array();
        foreach (Db::getInstance()->executeS('SELECT id_currency, iso_code FROM ' . _DB_PREFIX_ . 'currency WHERE deleted = 0') as $row) {
            $currencyIds[$row['iso_code']] = (int) $row['id_currency'];
        }
        out(array(
            'currencies' => $currencyIds,
            'ps_version' => _PS_VERSION_,
            'php_version' => PHP_VERSION,
            'shop_name' => (string) Configuration::get('PS_SHOP_NAME'),
            'installed' => (bool) $installed,
            'active' => $module ? (bool) $module->active : false,
            'version' => $module ? $module->version : null,
            'awaiting_state' => (int) Configuration::get('PAYVIFY_OS_AWAITING'),
            'awaiting_state_name' => Validate::isLoadedObject($state) ? $state->name : null,
            'awaiting_state_flags' => Validate::isLoadedObject($state) ? array('logable' => (bool) $state->logable, 'paid' => (bool) $state->paid, 'unremovable' => (bool) $state->unremovable, 'color' => $state->color, 'module_name' => $state->module_name) : null,
            'hooks' => $hooks,
            'tables' => array_map('array_values', $tables ?: array()),
            'cron_token_set' => strlen((string) Configuration::get('PAYVIFY_CRON_TOKEN')) === 32,
            'signing_key_set' => strlen((string) Configuration::get('PAYVIFY_SIGNING_KEY')) === 64,
            'title' => Configuration::get('PAYVIFY_TITLE', (int) Configuration::get('PS_LANG_DEFAULT')),
            'coins' => Configuration::get('PAYVIFY_COINS'),
            'api_base' => Configuration::get('PAYVIFY_API_BASE'),
        ));
        // no break
    case 'configure':
        foreach (jsonArg(2) as $key => $value) {
            if (strpos($key, 'PAYVIFY_') !== 0 && strpos($key, 'PS_') !== 0) {
                fail('refusing to set ' . $key);
            }
            Configuration::updateValue($key, $value);
        }
        out(array('ok' => true));
        // no break
    case 'config-values':
        $keys = jsonArg(2);
        $values = array();
        foreach ($keys as $key) {
            $values[$key] = Configuration::get($key);
        }
        out($values);
        // no break
    case 'prepare-customer':
        $customer = new Customer(2);
        $plain = arg(2, 'pvps-customer-1');
        $hashing = new PrestaShop\PrestaShop\Core\Crypto\Hashing();
        $customer->passwd = $hashing->hash($plain);
        $customer->update();
        out(array('id_customer' => (int) $customer->id, 'email' => $customer->email));
        // no break
    case 'finalize-cart':
        $args = jsonArg(2);
        $idCart = (int) Cart::lastNoneOrderedCart((int) $args['id_customer']);
        if (!$idCart) {
            fail('no open cart for customer');
        }
        $cart = new Cart($idCart);
        // Price computations from the command line need the cart, customer and currency in the context.
        $context->cart = $cart;
        $context->customer = new Customer((int) $cart->id_customer);
        $context->currency = new Currency((int) $cart->id_currency);
        if (!$cart->id_address_delivery) {
            $address = (int) Address::getFirstCustomerAddressId((int) $args['id_customer']);
            $cart->id_address_delivery = $address;
            $cart->id_address_invoice = $address;
        }
        $cart->id_carrier = (int) $args['id_carrier'];
        $cart->setDeliveryOption(array((int) $cart->id_address_delivery => (int) $args['id_carrier'] . ','));
        $cart->update();
        $cart = new Cart($idCart);
        $currency = new Currency((int) $cart->id_currency);
        out(array('id_cart' => (int) $cart->id, 'id_address_delivery' => (int) $cart->id_address_delivery, 'total' => (float) $cart->getOrderTotal(true, Cart::BOTH), 'currency' => $currency->iso_code, 'products' => count($cart->getProducts())));
        // no break
    case 'forget-invoices':
        // Test only: the shop never stored the answer of its request (a lost answer). Notes stay.
        Db::getInstance()->execute('DELETE FROM ' . _DB_PREFIX_ . 'payvify_order WHERE id_order = ' . (int) arg(2));
        out(orderDump((int) arg(2)));
        // no break
    case 'set-invoice-expiry':
        // Test only: the stored expiry of an invoice, in seconds from now (UTC, as the module stores it).
        $data = jsonArg(2);
        Db::getInstance()->execute('UPDATE ' . _DB_PREFIX_ . "payvify_order SET expires_at = '" . pSQL(gmdate('Y-m-d H:i:s', time() + (int) $data['seconds'])) . "' WHERE invoice_id = '" . pSQL((string) $data['invoice_id']) . "'");
        out(array('ok' => true));
        // no break
    case 'latest-order':
        $id = (int) Db::getInstance()->getValue('SELECT MAX(id_order) FROM ' . _DB_PREFIX_ . 'orders WHERE id_customer = ' . (int) arg(2, 2));
        out(array('id_order' => $id));
        // no break
    case 'order':
        out(orderDump((int) arg(2)));
        // no break
    case 'tokens':
        $module = module();
        $order = new Order((int) arg(2, 0));
        $data = array(
            'cron' => (string) Configuration::get('PAYVIFY_CRON_TOKEN'),
            'admin_modules' => Tools::getAdminToken('AdminModules' . (int) Tab::getIdFromClassName('AdminModules') . '1'),
        );
        if (Validate::isLoadedObject($order)) {
            $data['pay_url'] = $module->payUrl($order);
            $data['return_url'] = $module->returnUrl($order);
            $data['confirmation_url'] = $module->confirmationUrl($order);
        }
        $data['webhook_url'] = $module->webhookUrl();
        $data['cron_url'] = $module->cronUrl();
        out($data);
        // no break
    case 'test-connection':
        $module = module();
        $services = $module->services();
        out(array('result' => $services['client'] ? $services['client']->testConnection() : 'no client'));
        // no break
    case 'add-currency':
        $iso = strtoupper(arg(2, 'GBP'));
        $rate = (float) arg(3, '0.85');
        $id = (int) Currency::getIdByIsoCode($iso, 0, true);
        if (!$id) {
            $currency = new Currency();
            $currency->iso_code = $iso;
            $currency->numeric_iso_code = $iso === 'GBP' ? '826' : '392';
            $currency->precision = 2;
            $currency->conversion_rate = $rate;
            $currency->active = 1;
            $currency->name = array();
            $currency->symbol = array();
            foreach (Language::getLanguages(false) as $language) {
                $currency->name[(int) $language['id_lang']] = $iso;
                $currency->symbol[(int) $language['id_lang']] = $iso;
            }
            if (!$currency->add()) {
                fail('currency not added');
            }
            $id = (int) $currency->id;
        } else {
            $currency = new Currency($id);
            $currency->conversion_rate = $rate;
            $currency->active = 1;
            $currency->update();
        }
        Db::getInstance()->execute('INSERT IGNORE INTO ' . _DB_PREFIX_ . 'currency_shop (id_currency, id_shop, conversion_rate) VALUES (' . $id . ', 1, ' . $rate . ')');
        Db::getInstance()->execute('UPDATE ' . _DB_PREFIX_ . 'currency_shop SET conversion_rate = ' . $rate . ' WHERE id_currency = ' . $id);
        $idModule = (int) module()->id;
        Db::getInstance()->execute('INSERT IGNORE INTO ' . _DB_PREFIX_ . 'module_currency (id_module, id_shop, id_currency) VALUES (' . $idModule . ', 1, ' . $id . ')');
        Cache::clean('*');
        out(array('id_currency' => $id, 'iso' => $iso, 'rate' => $rate));
        // no break
    case 'currency-rates':
        $rates = array();
        foreach (Db::getInstance()->executeS('SELECT c.iso_code, cs.conversion_rate FROM ' . _DB_PREFIX_ . 'currency c INNER JOIN ' . _DB_PREFIX_ . 'currency_shop cs ON cs.id_currency = c.id_currency AND cs.id_shop = 1 WHERE c.deleted = 0') as $row) {
            $rates[$row['iso_code']] = (float) $row['conversion_rate'];
        }
        out(array('default_id' => (int) Configuration::get('PS_CURRENCY_DEFAULT'), 'rates' => $rates));
        // no break
    case 'set-currency-rate':
        $id = (int) Currency::getIdByIsoCode(strtoupper(arg(2)), 0, true);
        Db::getInstance()->execute('UPDATE ' . _DB_PREFIX_ . 'currency SET conversion_rate = ' . (float) arg(3) . ' WHERE id_currency = ' . $id);
        Db::getInstance()->execute('UPDATE ' . _DB_PREFIX_ . 'currency_shop SET conversion_rate = ' . (float) arg(3) . ' WHERE id_currency = ' . $id);
        out(array('ok' => true, 'id_currency' => $id));
        // no break
    case 'set-state':
        // Without email: mail templates need the Symfony container, which a plain CLI script has not got.
        $order = new Order((int) arg(2));
        $history = new OrderHistory();
        $history->id_order = (int) $order->id;
        $history->changeIdOrderState((int) arg(3), $order, !$order->hasInvoice());
        $history->add();
        out(array('ok' => true));
        // no break
    case 'available-for-cart':
        $cart = new Cart((int) arg(2));
        out(array('available' => module()->isAvailableForCart($cart)));
        // no break
    case 'render-admin-order':
        $html = Hook::exec('displayAdminOrderMainBottom', array('id_order' => (int) arg(2)), (int) module()->id);
        out(array('html' => (string) $html));
        // no break
    case 'render-payment-return':
        $order = new Order((int) arg(2));
        $html = Hook::exec('displayPaymentReturn', array('order' => $order), (int) module()->id);
        out(array('html' => (string) $html));
        // no break
    case 'invoice-amount':
        // What the module would send for an order total in a currency (uses the shop's real rates).
        $module = module();
        $services = $module->services();
        $idCurrency = (int) Currency::getIdByIsoCode(strtoupper(arg(2)), 0, true);
        $rate = PayvifyAmount::isNativeCurrency(arg(2)) ? 1.0 : $services['shop']->usdRate($idCurrency, 1);
        out(array('rate' => $rate, 'amount' => PayvifyAmount::invoiceAmount((float) arg(3), arg(2), $rate)));
        // no break
    case 'poll':
        out(module()->runPoll());
        // no break
    case 'logs':
        $rows = Db::getInstance()->executeS('SELECT severity, message, object_type, object_id FROM ' . _DB_PREFIX_ . "log WHERE message LIKE 'Payvify:%' ORDER BY id_log ASC");
        out(array('logs' => $rows));
        // no break
    default:
        fail('unknown command ' . $cmd);
}
