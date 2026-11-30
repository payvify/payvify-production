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

require_once dirname(__FILE__) . '/../../classes/PayvifyJsonResponse.php';

/**
 * Scheduled status check: /module/payvify/cron?token=<token shown in the module settings>.
 *
 * Asks Payvify about up to 20 recent invoices whose orders still wait for
 * payment, so orders are updated even when webhooks are blocked. Run it every
 * 10 minutes from the hosting control panel.
 */
class PayvifyCronModuleFrontController extends ModuleFrontController
{
    use PayvifyJsonResponse;

    /** @var bool */
    public $ssl = true;

    /** @var Payvify */
    public $module;

    public function postProcess()
    {
        $this->stopCookie();
        $expected = (string) Configuration::get('PAYVIFY_CRON_TOKEN');
        $token = Tools::getValue('token');
        if ($expected === '' || !is_string($token) || !hash_equals($expected, $token)) {
            $this->sendJson(403, array('error' => 'Invalid token.'));
        }
        try {
            $summary = $this->module->runPoll();
        } catch (Throwable $e) {
            $services = $this->module->services();
            $services['logger']->error('The scheduled status check failed: ' . $e->getMessage());
            $this->sendJson(500, array('error' => 'The status check failed. See Advanced Parameters > Logs.'));
        }
        $this->sendJson(200, $summary);
    }
}
