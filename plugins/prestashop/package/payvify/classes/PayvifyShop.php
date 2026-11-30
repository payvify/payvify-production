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
 * Everything the module does to PrestaShop orders goes through this class:
 * reading their state and totals, moving them to "Payment accepted" and
 * writing internal notes. It uses only APIs present in PrestaShop 1.7.8 to 9.
 */
class PayvifyShop
{
    /** @var int */
    private $awaitingStateId;

    /**
     * @param int $awaitingStateId id of the "Awaiting Payvify payment" order status
     */
    public function __construct($awaitingStateId)
    {
        $this->awaitingStateId = (int) $awaitingStateId;
    }

    /**
     * @return int
     */
    public function awaitingStateId()
    {
        return $this->awaitingStateId;
    }

    /**
     * @param int $idOrder
     *
     * @return Order|null
     */
    public function loadOrder($idOrder)
    {
        if ((int) $idOrder <= 0) {
            return null;
        }
        $order = new Order((int) $idOrder);

        return Validate::isLoadedObject($order) ? $order : null;
    }

    /**
     * PrestaShop splits a cart into several orders (same reference) when its
     * products ship separately. One Payvify invoice pays all of them.
     *
     * @param Order $order
     *
     * @return Order[]
     */
    public function ordersForPayment($order)
    {
        $orders = array();
        if (!empty($order->reference)) {
            foreach (Order::getByReference($order->reference) as $candidate) {
                if ((int) $candidate->id_cart === (int) $order->id_cart && $candidate->module === $order->module) {
                    $orders[(int) $candidate->id] = $candidate;
                }
            }
        }
        if (!isset($orders[(int) $order->id])) {
            $orders[(int) $order->id] = $order;
        }
        ksort($orders);

        return array_values($orders);
    }

    /**
     * @param Order[] $orders
     *
     * @return float total with taxes, in the order currency
     */
    public function orderTotal(array $orders)
    {
        $total = 0.0;
        foreach ($orders as $order) {
            $total += (float) $order->total_paid_tax_incl;
        }

        return $total;
    }

    /**
     * @param Order $order
     *
     * @return string ISO code of the order currency, empty when unknown
     */
    public function currencyIso($order)
    {
        $currency = new Currency((int) $order->id_currency);

        return Validate::isLoadedObject($currency) ? strtoupper((string) $currency->iso_code) : '';
    }

    /**
     * USD for one unit of a shop currency, from the shop's exchange rates
     * (International > Localization > Currencies).
     *
     * @param int $idCurrency
     * @param int $idShop
     *
     * @return float|null null when USD is not set up in the shop or a rate is missing
     */
    public function usdRate($idCurrency, $idShop)
    {
        $from = new Currency((int) $idCurrency, null, (int) $idShop);
        if (!Validate::isLoadedObject($from)) {
            return null;
        }
        if (strtoupper((string) $from->iso_code) === 'USD') {
            return 1.0;
        }
        $idUsd = (int) Currency::getIdByIsoCode('USD', (int) $idShop);
        if ($idUsd <= 0) {
            return null;
        }
        $usd = new Currency($idUsd, null, (int) $idShop);
        if (!Validate::isLoadedObject($usd) || !empty($usd->deleted)) {
            return null;
        }
        $idDefault = (int) Configuration::get('PS_CURRENCY_DEFAULT', null, null, (int) $idShop);

        return PayvifyAmount::usdRate(
            (float) $from->conversion_rate,
            (float) $usd->conversion_rate,
            (int) $from->id === $idDefault,
            $idUsd === $idDefault
        );
    }

    /**
     * @param Order $order
     *
     * @return bool the order is in the "Awaiting Payvify payment" status
     */
    public function isAwaiting($order)
    {
        return $this->awaitingStateId > 0 && (int) $order->current_state === $this->awaitingStateId;
    }

    /**
     * @param Order $order
     *
     * @return bool the order is, or has been, in a paid status
     */
    public function isPaid($order)
    {
        $state = new OrderState((int) $order->current_state);
        if (Validate::isLoadedObject($state) && $state->paid) {
            return true;
        }

        return (bool) $order->hasBeenPaid();
    }

    /**
     * @param Order $order
     *
     * @return string name of the current status, for notes
     */
    public function stateName($order)
    {
        $state = new OrderState((int) $order->current_state, (int) Configuration::get('PS_LANG_DEFAULT'));
        if (!Validate::isLoadedObject($state)) {
            return 'status ' . (int) $order->current_state;
        }
        $name = is_array($state->name) ? reset($state->name) : $state->name;

        return (string) $name;
    }

    /**
     * Moves the order to "Payment accepted" (with PrestaShop's usual emails,
     * invoice and payment record) and stores the transaction hash on the payment.
     *
     * @param Order $order
     * @param string $txHash
     *
     * @throws PrestaShopException when the paid status is not configured
     */
    public function markPaid($order, $txHash)
    {
        $paidState = (int) Configuration::get('PS_OS_PAYMENT');
        if ($paidState <= 0) {
            throw new PrestaShopException('The "Payment accepted" order status (PS_OS_PAYMENT) is not configured.');
        }
        $order->setCurrentState($paidState);

        if ($txHash === '') {
            return;
        }
        foreach ($order->getOrderPaymentCollection() as $payment) {
            if (trim((string) $payment->transaction_id) === '') {
                $payment->transaction_id = substr($txHash, 0, 254);
                $payment->update();
            }
        }
    }

    /**
     * Adds a line visible only to employees: the order's internal note on
     * PrestaShop 8 and 9, a private order message on 1.7.8. Call it after any
     * status change, never before (a status change saves the whole order).
     *
     * @param Order $order
     * @param string $text
     */
    public function addOrderNote($order, $text)
    {
        $line = '[Payvify ' . gmdate('Y-m-d H:i') . ' UTC] ' . $text;
        if (property_exists($order, 'note')) {
            Db::getInstance()->execute(
                'UPDATE `' . _DB_PREFIX_ . 'orders` SET `note` = TRIM(LEADING \'\n\' FROM CONCAT(IFNULL(`note`, \'\'), \'\n\', \''
                . pSQL($line) . '\')) WHERE `id_order` = ' . (int) $order->id
            );

            return;
        }
        $message = new Message();
        $message->message = $line;
        $message->id_order = (int) $order->id;
        $message->id_cart = (int) $order->id_cart;
        $message->id_customer = (int) $order->id_customer;
        $message->private = true;
        $message->add();
    }
}
