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
 * The three public addresses of the module. Each decide*() method returns what
 * to answer, so it can be tested; the serve*() methods read the request and send
 * the answer, and are all the entry files call.
 *
 *   modules/gateways/callback/payvify.php  webhook (POST, signed)
 *   modules/gateways/payvify/pay.php       the Pay now form (POST, signed token)
 *   modules/gateways/payvify/return.php    where Payvify sends the client back (GET, signed token)
 */
final class Entry
{
    const FLASH_KEY = 'payvify_flash';
    const FLASH_SECONDS = 900;

    // ------------------------------------------------------------------
    // Webhook
    // ------------------------------------------------------------------

    public static function serveWebhook()
    {
        // Recording a payment runs the WHMCS invoice-paid automation; it must finish
        // even if Payvify stops waiting after 8 seconds.
        ignore_user_abort(true);
        $reply = array('status' => 500, 'body' => array('error' => 'Internal error.'));
        $answered = false;
        try {
            $params = Platform::gatewayParams();
            $platform = new Platform($params, Settings::fromParams($params));
            $raw = file_get_contents('php://input', false, null, 0, Webhook::MAX_BODY_BYTES + 1);
            $signature = isset($_SERVER['HTTP_X_PAYVIFY_SIGNATURE']) ? (string) $_SERVER['HTTP_X_PAYVIFY_SIGNATURE'] : null;
            $method = isset($_SERVER['REQUEST_METHOD']) ? (string) $_SERVER['REQUEST_METHOD'] : 'GET';
            // Where the server can end the response early (PHP-FPM, LiteSpeed), Payvify
            // gets its 200 as soon as the payment is claimed. If recording then fails,
            // the claim is released and the status check records it within minutes.
            $early = null;
            if (function_exists('fastcgi_finish_request') || function_exists('litespeed_finish_request')) {
                $early = function (array $earlyReply) use (&$answered) {
                    Entry::sendJson($earlyReply['status'], $earlyReply['body']);
                    $answered = true;
                    if (function_exists('fastcgi_finish_request')) {
                        fastcgi_finish_request();
                    } else {
                        litespeed_finish_request();
                    }
                };
            }
            $reply = Webhook::handle($method, $raw === false ? '' : $raw, $signature, $platform, time(), null, $early);
        } catch (\Throwable $e) {
            if (function_exists('logActivity')) {
                logActivity('Payvify webhook error: ' . Settings::cleanText($e->getMessage(), 300));
            }
        }
        if (!$answered) {
            self::sendJson($reply['status'], $reply['body']);
        }
    }

    /**
     * @param int $status
     * @param array $body
     */
    public static function sendJson($status, array $body)
    {
        if (!headers_sent()) {
            http_response_code((int) $status);
            header('Content-Type: application/json; charset=utf-8');
            header('Cache-Control: no-store');
            header('X-Content-Type-Options: nosniff');
        }
        echo json_encode($body, JSON_UNESCAPED_SLASHES);
    }

    // ------------------------------------------------------------------
    // Pay now (pay.php)
    // ------------------------------------------------------------------

    public static function servePay()
    {
        $params = Platform::gatewayParams();
        $platform = new Platform($params, Settings::fromParams($params));
        $method = isset($_SERVER['REQUEST_METHOD']) ? (string) $_SERVER['REQUEST_METHOD'] : 'GET';
        try {
            $decision = self::decidePay($platform, $method, $_POST, $_GET, time());
        } catch (\Throwable $e) {
            $invoiceId = isset($_POST['invoiceid']) ? (int) $_POST['invoiceid'] : 0;
            $platform->logActivity('Payvify: starting the crypto payment for invoice #' . $invoiceId . ' failed: ' . Settings::cleanText($e->getMessage(), 300));
            $decision = array(
                'redirect' => $invoiceId > 0 ? $platform->invoiceUrl($invoiceId) : $platform->invoicesUrl(),
                'flash' => $invoiceId > 0 ? array('invoice' => $invoiceId, 'type' => 'error', 'message' => Payments::MSG_START_FAILED) : null,
            );
        }
        self::finish($decision);
    }

    /**
     * @param Platform $platform
     * @param string $method
     * @param array $post
     * @param array $get
     * @param int $now
     * @param Payments|null $payments
     *
     * @return array array('redirect' => string, 'flash' => array|null)
     */
    public static function decidePay(Platform $platform, $method, array $post, array $get, $now, ?Payments $payments = null)
    {
        $settings = $platform->settings();
        $raw = isset($post['invoiceid']) ? $post['invoiceid'] : (isset($get['invoiceid']) ? $get['invoiceid'] : '');
        $invoiceId = is_scalar($raw) && ctype_digit((string) $raw) ? (int) $raw : 0;
        if ($invoiceId <= 0) {
            return array('redirect' => $platform->invoicesUrl(), 'flash' => null);
        }
        $invoiceUrl = $platform->invoiceUrl($invoiceId);
        if (strtoupper((string) $method) !== 'POST') {
            // Only the form on the invoice starts a payment, never a link or a page view.
            return array('redirect' => $invoiceUrl, 'flash' => null);
        }
        if (!$settings->active) {
            return array('redirect' => $invoiceUrl, 'flash' => self::flashData($invoiceId, 'error', Payments::MSG_UNAVAILABLE));
        }
        $token = isset($post['token']) ? $post['token'] : '';
        if (!Security::checkLinkToken('pay', $invoiceId, $token, $settings->webhookSecret)) {
            return array('redirect' => $invoiceUrl, 'flash' => self::flashData($invoiceId, 'error', 'This payment button is out of date. Please use the Pay now button on this page.'));
        }
        $payments = $payments !== null ? $payments : new Payments($platform);
        $outcome = $payments->start($invoiceId, $now);

        return array(
            'redirect' => $outcome['redirect'],
            'flash' => $outcome['message'] !== '' ? self::flashData($invoiceId, $outcome['ok'] ? 'info' : 'error', $outcome['message']) : null,
        );
    }

    // ------------------------------------------------------------------
    // Return from the payment page (return.php)
    // ------------------------------------------------------------------

    public static function serveReturn()
    {
        $params = Platform::gatewayParams();
        $platform = new Platform($params, Settings::fromParams($params));
        try {
            $decision = self::decideReturn($platform, $_GET, time());
        } catch (\Throwable $e) {
            $invoiceId = isset($_GET['invoiceid']) ? (int) $_GET['invoiceid'] : 0;
            $decision = array('redirect' => $invoiceId > 0 ? $platform->invoiceUrl($invoiceId) : $platform->invoicesUrl(), 'flash' => null);
        }
        self::finish($decision);
    }

    /**
     * Checks the payment with Payvify (landing here proves nothing by itself),
     * records it when it is paid, then shows the invoice.
     *
     * @param Platform $platform
     * @param array $get
     * @param int $now
     * @param Payments|null $payments
     *
     * @return array array('redirect' => string, 'flash' => array|null)
     */
    public static function decideReturn(Platform $platform, array $get, $now, ?Payments $payments = null)
    {
        $settings = $platform->settings();
        $raw = isset($get['invoiceid']) ? $get['invoiceid'] : '';
        $invoiceId = is_scalar($raw) && ctype_digit((string) $raw) ? (int) $raw : 0;
        if ($invoiceId <= 0) {
            return array('redirect' => $platform->invoicesUrl(), 'flash' => null);
        }
        $invoiceUrl = $platform->invoiceUrl($invoiceId);
        $token = isset($get['token']) ? $get['token'] : '';
        if (!$settings->active || !Security::checkLinkToken('return', $invoiceId, $token, $settings->webhookSecret)) {
            return array('redirect' => $invoiceUrl, 'flash' => null);
        }
        $payments = $payments !== null ? $payments : new Payments($platform);
        $summary = $payments->checkInvoice($invoiceId, 'return', $now, 3);
        $invoice = $platform->invoice($invoiceId);
        if ($invoice !== null && $invoice['status'] === 'Paid') {
            return array('redirect' => $invoiceUrl . '&paymentsuccess=true', 'flash' => null);
        }
        if ($summary['applied']) {
            return array('redirect' => $invoiceUrl, 'flash' => self::flashData($invoiceId, 'info', 'Your crypto payment was recorded. A balance is still due on this invoice; please pay the rest or contact us.'));
        }
        if (in_array('review', $summary['results'], true)) {
            return array('redirect' => $invoiceUrl, 'flash' => self::flashData($invoiceId, 'info', Payments::MSG_IN_REVIEW));
        }
        if (in_array('confirming', $summary['statuses'], true)) {
            return array('redirect' => $invoiceUrl, 'flash' => self::flashData($invoiceId, 'info', 'We have seen your crypto payment and are waiting for network confirmations. This invoice is marked paid automatically once it is confirmed.'));
        }
        if (in_array('pending', $summary['statuses'], true)) {
            return array('redirect' => $invoiceUrl, 'flash' => self::flashData($invoiceId, 'info', 'The crypto payment has not arrived yet. If you have just paid, this invoice is updated within a few minutes.'));
        }

        return array('redirect' => $invoiceUrl, 'flash' => null);
    }

    // ------------------------------------------------------------------
    // Shared
    // ------------------------------------------------------------------

    /**
     * @param array $decision
     */
    private static function finish(array $decision)
    {
        if (!empty($decision['flash'])) {
            self::putFlash($decision['flash']);
        }
        $url = str_replace(array("\r", "\n"), '', (string) $decision['redirect']);
        if ($url === '') {
            $url = '/';
        }
        if (!headers_sent()) {
            header('Cache-Control: no-store');
            header('Location: ' . $url, true, 303);
        } else {
            echo '<a href="' . Html::e($url) . '">Continue</a>';
        }
    }

    /**
     * @param int $invoiceId
     * @param string $type info or error
     * @param string $message
     *
     * @return array
     */
    public static function flashData($invoiceId, $type, $message)
    {
        return array('invoice' => (int) $invoiceId, 'type' => $type === 'error' ? 'error' : 'info', 'message' => (string) $message, 'at' => time());
    }

    /**
     * A message for the client, shown once on the invoice page by payvify_link().
     *
     * @param array $flash
     */
    public static function putFlash(array $flash)
    {
        if (session_status() === PHP_SESSION_ACTIVE || isset($_SESSION)) {
            $_SESSION[self::FLASH_KEY] = $flash;
        }
    }

    /**
     * @param int $invoiceId
     *
     * @return array|null the message for this invoice, removed from the session
     */
    public static function takeFlash($invoiceId)
    {
        if (!isset($_SESSION) || !is_array($_SESSION) || !isset($_SESSION[self::FLASH_KEY]) || !is_array($_SESSION[self::FLASH_KEY])) {
            return null;
        }
        $flash = $_SESSION[self::FLASH_KEY];
        if (!isset($flash['invoice']) || (int) $flash['invoice'] !== (int) $invoiceId) {
            return null;
        }
        unset($_SESSION[self::FLASH_KEY]);
        if (!isset($flash['message'], $flash['type'], $flash['at']) || time() - (int) $flash['at'] > self::FLASH_SECONDS) {
            return null;
        }

        return array('type' => $flash['type'] === 'error' ? 'error' : 'info', 'message' => Settings::cleanText($flash['message'], 400));
    }
}
