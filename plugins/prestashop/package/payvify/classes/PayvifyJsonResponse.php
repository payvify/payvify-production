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
 * For the machine endpoints (webhook, cron): a JSON answer with the right
 * status code, no redirect, no cookie, and still working while the shop is in
 * maintenance mode.
 */
trait PayvifyJsonResponse
{
    /**
     * Webhooks and status checks must keep working while the shop is closed for maintenance.
     */
    protected function displayMaintenancePage()
    {
    }

    /**
     * Payvify's servers are not customers: geolocation restrictions do not apply to them.
     */
    protected function displayRestrictedCountryPage()
    {
    }

    /**
     * No visitor cookie for machine requests.
     */
    protected function stopCookie()
    {
        if (isset($this->context->cookie) && is_object($this->context->cookie) && method_exists($this->context->cookie, 'disallowWriting')) {
            $this->context->cookie->disallowWriting();
        }
    }

    /**
     * @param int $status
     * @param array $body
     */
    protected function sendJson($status, array $body)
    {
        while (ob_get_level() > 0) {
            ob_end_clean();
        }
        http_response_code((int) $status);
        if ((int) $status === 405) {
            header('Allow: POST');
        }
        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: no-store, max-age=0');
        header('X-Robots-Tag: noindex, nofollow');
        echo json_encode($body, JSON_UNESCAPED_SLASHES);
        exit;
    }

    /**
     * @param string $name e.g. X-Payvify-Signature
     *
     * @return string|null
     */
    protected static function requestHeader($name)
    {
        $key = 'HTTP_' . strtoupper(str_replace('-', '_', $name));
        if (isset($_SERVER[$key]) && is_string($_SERVER[$key])) {
            return $_SERVER[$key];
        }
        if (function_exists('getallheaders')) {
            $headers = getallheaders();
            if (is_array($headers)) {
                foreach ($headers as $header => $value) {
                    if (is_string($header) && strcasecmp($header, $name) === 0 && is_string($value)) {
                        return $value;
                    }
                }
            }
        }

        return null;
    }
}
