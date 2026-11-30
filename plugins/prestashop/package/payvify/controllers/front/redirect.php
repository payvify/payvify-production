<?php
/**
 * Payvify crypto payments for PrestaShop.
 *
 * @author    Payvify
 * @copyright 2026 Payvify
 * @license   MIT License. Copyright (c) 2026 Payvify. See LICENSE.md in this module.
 * @link      https://payvify.io/integrations/prestashop
 */
if (!defined('_PS_VERSION_')) {
    exit;
}

/**
 * The payment step.
 *
 * From the checkout (POST, no id_order): creates the order in "Awaiting
 * Payvify payment", creates the Payvify invoice and sends the customer to
 * the Payvify payment page.
 *
 * With id_order and token (links on the confirmation page, in the customer
 * account and on the order page): sends the customer back to the open
 * invoice of that order, or creates a new one when the last one expired.
 * A POST with payvify_switch=1 cancels an order whose payment could not
 * start and gives the customer the cart back to choose another payment method.
 */
class PayvifyRedirectModuleFrontController extends ModuleFrontController
{
    /** @var bool */
    public $ssl = true;

    /** @var Payvify */
    public $module;

    /** @var array|null array('order' => Order|null, 'error' => string) when an error page is shown */
    private $failure;

    public function postProcess()
    {
        $idOrder = (int) Tools::getValue('id_order');
        if ($idOrder > 0) {
            $this->handleOrder($idOrder);

            return;
        }
        $this->handleCart();
    }

    public function initContent()
    {
        parent::initContent();
        if ($this->failure === null) {
            return;
        }
        $order = $this->failure['order'];
        $error = $this->failure['error'];
        $retry = $order !== null && in_array($error, array('api', 'db', 'not_found'), true);
        $this->context->smarty->assign(array(
            'payvify_error' => in_array($error, array('currency', 'review', 'not_awaiting', 'unavailable'), true) ? $error : 'api',
            'payvify_reference' => $order !== null ? (string) $order->reference : '',
            'payvify_retry_url' => $retry ? $this->module->payUrl($order) : '',
            'payvify_switch_url' => $order !== null && $this->canSwitch($order) ? $this->module->payUrl($order) : '',
            'payvify_contact_url' => $this->context->link->getPageLink('contact', true),
            'payvify_history_url' => $this->context->link->getPageLink('history', true),
            'payvify_checkout_url' => $order === null ? $this->context->link->getPageLink('order', true) : '',
        ));
        $this->setTemplate('module:payvify/views/templates/front/payment_error.tpl');
    }

    private function handleCart()
    {
        $cart = $this->context->cart;
        if (!Validate::isLoadedObject($cart) || !$cart->id_customer || !$cart->id_address_delivery || !$cart->id_address_invoice || !$this->module->active) {
            Tools::redirect('index.php?controller=order&step=1');
        }
        if ($cart->orderExists()) {
            // A second click on "Place order": continue with the order already created.
            $idOrder = (int) Order::getIdByCartId((int) $cart->id);
            $order = $idOrder > 0 ? new Order($idOrder) : null;
            if ($order !== null && Validate::isLoadedObject($order) && $order->module === $this->module->name && (int) $order->id_customer === (int) $cart->id_customer) {
                $this->startPayment($order);

                return;
            }
            Tools::redirect('index.php?controller=order&step=1');
        }
        if (!$this->isAuthorized() || !$this->module->isAvailableForCart($cart)) {
            $this->failure = array('order' => null, 'error' => 'unavailable');

            return;
        }
        $customer = new Customer((int) $cart->id_customer);
        if (!Validate::isLoadedObject($customer)) {
            Tools::redirect('index.php?controller=order&step=1');
        }

        $services = $this->module->services();
        $currency = new Currency((int) $cart->id_currency);
        $total = (float) $cart->getOrderTotal(true, Cart::BOTH);
        try {
            $this->module->validateOrder(
                (int) $cart->id,
                $services['shop']->awaitingStateId(),
                $total,
                $this->module->displayName,
                null,
                array(),
                (int) $currency->id,
                false,
                $customer->secure_key
            );
        } catch (Throwable $e) {
            $services['logger']->error('The order could not be created from cart ' . (int) $cart->id . ': ' . $e->getMessage(), 'Cart', (int) $cart->id);
            $this->failure = array('order' => null, 'error' => 'api');

            return;
        }
        $order = new Order((int) $this->module->currentOrder);
        if (!Validate::isLoadedObject($order)) {
            $this->failure = array('order' => null, 'error' => 'api');

            return;
        }
        $this->startPayment($order);
    }

    /**
     * @param int $idOrder
     */
    private function handleOrder($idOrder)
    {
        $order = new Order($idOrder);
        if (!Validate::isLoadedObject($order)
            || $order->module !== $this->module->name
            || !$this->module->isValidOrderToken('pay', $order, Tools::getValue('token'))
        ) {
            Tools::redirect($this->context->link->getPageLink('history', true));
        }
        if (Tools::getValue('payvify_switch') && isset($_SERVER['REQUEST_METHOD']) && strtoupper($_SERVER['REQUEST_METHOD']) === 'POST') {
            $this->switchPaymentMethod($order);

            return;
        }
        $this->startPayment($order);
    }

    /**
     * @param Order $order
     */
    private function startPayment($order)
    {
        $services = $this->module->services();
        if ($services['checkout'] === null) {
            $services['logger']->error('The Payvify URL in the module settings is not valid, so order ' . (int) $order->id . ' could not be sent to Payvify.', 'Order', (int) $order->id);
            $this->failure = array('order' => $order, 'error' => 'api');

            return;
        }
        $result = $services['checkout']->startForOrder((int) $order->id);
        if ($result['ok']) {
            Tools::redirect($result['url']);
        }
        if ($result['error'] === 'paid') {
            Tools::redirect($this->module->confirmationUrl($order));
        }
        $this->failure = array('order' => $order, 'error' => $result['error']);
    }

    /**
     * Cancels an order whose crypto payment could not start and gives the
     * customer the same cart back, so another payment method can be chosen.
     *
     * @param Order $order
     */
    private function switchPaymentMethod($order)
    {
        $services = $this->module->services();
        $store = $services['store'];
        $lockName = 'order_' . (int) $order->id;
        if (!$store->lock($lockName, 10)) {
            $this->failure = array('order' => $order, 'error' => 'api');

            return;
        }
        try {
            $order = new Order((int) $order->id);
            if (!$this->canSwitch($order)) {
                $this->failure = array('order' => $order, 'error' => 'not_awaiting');

                return;
            }
            $cart = new Cart((int) $order->id_cart);
            $copy = Validate::isLoadedObject($cart) ? $cart->duplicate() : false;
            if (!is_array($copy) || empty($copy['success']) || !isset($copy['cart']) || !Validate::isLoadedObject($copy['cart'])) {
                $this->failure = array('order' => $order, 'error' => 'api');

                return;
            }
            // No email: the customer is placing a new order right now.
            $history = new OrderHistory();
            $history->id_order = (int) $order->id;
            $history->changeIdOrderState((int) Configuration::get('PS_OS_CANCELED'), $order, !$order->hasInvoice());
            $history->add();

            $text = 'The crypto payment could not start and the customer chose another payment method, so this order was cancelled and the cart was given back to the customer.';
            $store->addNote((int) $order->id, '', 'info', $text);
            $services['shop']->addOrderNote($order, $text);

            $this->context->cookie->id_cart = (int) $copy['cart']->id;
            $this->context->cart = $copy['cart'];
            $this->context->cookie->write();
        } finally {
            $store->unlock($lockName);
        }
        Tools::redirect($this->context->link->getPageLink('order', true));
    }

    /**
     * The customer may switch to another payment method only from their own
     * session, while nothing can still be paid on the order, and when the order
     * used no voucher (a voucher used once could not be applied again).
     *
     * @param Order $order
     *
     * @return bool
     */
    private function canSwitch($order)
    {
        $services = $this->module->services();
        if (!$services['shop']->isAwaiting($order)) {
            return false;
        }
        if (!$this->context->customer || (int) $this->context->customer->id !== (int) $order->id_customer) {
            return false;
        }
        if ($order->getCartRules()) {
            return false;
        }
        foreach ($services['store']->listForOrder((int) $order->id) as $row) {
            if ($row['status'] !== PayvifyOrderStore::STATUS_EXPIRED) {
                return false;
            }
        }

        return true;
    }

    /**
     * The payment option may have been removed since the checkout page was shown
     * (address, carrier or currency changed): check the module is still allowed.
     *
     * @return bool
     */
    private function isAuthorized()
    {
        foreach (Module::getPaymentModules() as $module) {
            if (isset($module['name']) && $module['name'] === $this->module->name) {
                return true;
            }
        }

        return false;
    }
}
