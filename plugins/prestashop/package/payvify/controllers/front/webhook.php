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
 * Webhook endpoint: /module/payvify/webhook (POST only).
 *
 * The X-Payvify-Signature header is checked against the raw body before any
 * order is looked at. Answers are JSON, never redirects, and come back well
 * within Payvify's 8-second limit.
 */
class PayvifyWebhookModuleFrontController extends ModuleFrontController
{
    use PayvifyJsonResponse;

    /** @var bool */
    public $ssl = true;

    /** @var Payvify */
    public $module;

    public function postProcess()
    {
        $this->stopCookie();
        $method = isset($_SERVER['REQUEST_METHOD']) ? strtoupper((string) $_SERVER['REQUEST_METHOD']) : 'GET';
        $raw = '';
        if ($method === 'POST') {
            $raw = (string) file_get_contents('php://input', false, null, 0, 262145);
            if (strlen($raw) > 262144) {
                $this->sendJson(413, array('error' => 'Body too large.'));
            }
        }
        $services = $this->module->services();
        try {
            $result = $services['processor']->handleWebhook($method, $raw, self::requestHeader('X-Payvify-Signature'));
        } catch (Throwable $e) {
            $services['logger']->error('The webhook could not be processed: ' . $e->getMessage());
            $result = array(500, array('error' => 'The webhook could not be processed. It will be retried.'));
        }
        $this->sendJson($result[0], $result[1]);
    }
}
