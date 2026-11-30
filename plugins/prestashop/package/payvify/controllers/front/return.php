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
 * Where Payvify's "Return to store" link brings the customer back
 * (the success_url of the invoice).
 *
 * Arriving here does not prove a payment, so the module asks Payvify for the
 * invoice status first (this also covers shops where webhooks are blocked),
 * then shows PrestaShop's order confirmation page.
 */
class PayvifyReturnModuleFrontController extends ModuleFrontController
{
    /** @var bool */
    public $ssl = true;

    /** @var Payvify */
    public $module;

    public function postProcess()
    {
        $order = new Order((int) Tools::getValue('id_order'));
        if (!Validate::isLoadedObject($order)
            || $order->module !== $this->module->name
            || !$this->module->isValidOrderToken('return', $order, Tools::getValue('token'))
        ) {
            Tools::redirect($this->context->link->getPageLink('index', true));
        }

        $services = $this->module->services();
        if ($services['shop']->isAwaiting($order)) {
            try {
                // At most two requests, and not again within 10 seconds when the page is reloaded.
                $services['processor']->checkOrder((int) $order->id, 8, 10, 2);
            } catch (Throwable $e) {
                $services['logger']->error('Status check on return failed for order ' . (int) $order->id . ': ' . $e->getMessage(), 'Order', (int) $order->id);
            }
        }

        Tools::redirect($this->module->confirmationUrl($order));
    }
}
