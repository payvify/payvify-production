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
 * Admin-area helpers and the checkout filter, used by includes/hooks/payvify_pages.php
 * and by the gateway settings notes.
 *
 * Admin actions run only inside WHMCS admin pages, which WHMCS has already
 * protected with the admin login and the page's permission (Configure Payment
 * Gateways for the settings, the invoice permissions for an invoice). They also
 * need a token bound to the admin, the admin session and the saved settings.
 */
final class AdminUi
{
    /** @var array|null the Test connection result of this request */
    private static $testResult = null;

    /**
     * @return int the logged-in admin, 0 when none
     */
    public static function adminId()
    {
        return isset($_SESSION) && is_array($_SESSION) && isset($_SESSION['adminid']) ? (int) $_SESSION['adminid'] : 0;
    }

    /**
     * @param string $purpose
     * @param Settings $settings
     *
     * @return string "" when no token can be made
     */
    public static function token($purpose, Settings $settings)
    {
        return Security::adminToken($purpose, self::adminId(), (string) session_id(), $settings->adminKeyMaterial());
    }

    // ------------------------------------------------------------------
    // Test connection (gateway settings page)
    // ------------------------------------------------------------------

    /**
     * Runs the test when the page was opened from the Test connection link.
     * The result is kept for the rest of the request, so the notice at the top
     * of the page and the settings notes show the same answer from one call.
     *
     * @param Settings $settings
     * @param array $get
     * @param ApiClient|null $api
     *
     * @return array|null ApiClient::testConnection(), or null when no test was asked for
     */
    public static function requestedTest(Settings $settings, array $get, ?ApiClient $api = null)
    {
        if (self::$testResult !== null) {
            return self::$testResult;
        }
        if (!defined('ADMINAREA') || empty($get['payvify_test']) || !isset($get['payvify_token'])) {
            return null;
        }
        if (!Security::checkAdminToken('test', self::adminId(), (string) session_id(), $settings->adminKeyMaterial(), $get['payvify_token'])) {
            return null;
        }
        $api = $api !== null ? $api : new ApiClient($settings->apiBase, $settings->apiKey);
        self::$testResult = $api->testConnection();

        return self::$testResult;
    }

    /**
     * Forgets the cached test result (tests only).
     */
    public static function resetCache()
    {
        self::$testResult = null;
    }

    /**
     * @param array $result
     *
     * @return string HTML
     */
    public static function testResultAlert(array $result)
    {
        $type = $result['result'] === 'valid' ? 'success' : ($result['result'] === 'unreachable' ? 'warning' : 'danger');

        return Html::alert($type, 'Payvify test connection: ' . $result['message']);
    }

    /**
     * The Test connection part of the settings notes.
     *
     * @param Settings $settings
     *
     * @return string HTML
     */
    public static function testConnectionBlock(Settings $settings)
    {
        if (!defined('ADMINAREA')) {
            return '';
        }
        if ($settings->adminKeyMaterial() === '') {
            return '<p>Save the API key and webhook secret, then come back here to test the connection.</p>';
        }
        $token = self::token('test', $settings);
        if ($token === '') {
            return '';
        }
        $html = '';
        $result = self::requestedTest($settings, $_GET);
        if ($result !== null) {
            $html .= self::testResultAlert($result);
        }
        $href = 'configgateways.php?payvify_test=1&payvify_token=' . rawurlencode($token);

        return $html . '<p><a class="btn btn-default btn-sm" href="' . Html::e($href) . '">Test connection</a> '
            . 'Sends an empty request with the saved API key to Payvify and tells you whether the key works.</p>';
    }

    /**
     * For the AdminAreaHeaderOutput hook on the gateway settings page.
     *
     * @param array $get
     *
     * @return string HTML
     */
    public static function testConnectionNotice(array $get)
    {
        if (empty($get['payvify_test'])) {
            return '';
        }
        $params = Platform::gatewayParams();
        if (empty($params['type'])) {
            return '';
        }
        $result = self::requestedTest(Settings::fromParams($params), $get);

        return $result === null ? '' : self::testResultAlert($result);
    }

    // ------------------------------------------------------------------
    // Admin invoice page
    // ------------------------------------------------------------------

    /**
     * For the AdminInvoicesControlsOutput hook: the Payvify invoices of this
     * invoice and a "Check payment status now" action.
     *
     * @param int $invoiceId
     * @param array $get
     * @param int $now
     * @param Payments|null $payments
     *
     * @return string HTML
     */
    public static function invoicePanel($invoiceId, array $get, $now, ?Payments $payments = null)
    {
        $invoiceId = (int) $invoiceId;
        if (!defined('ADMINAREA') || $invoiceId <= 0) {
            return '';
        }
        $params = Platform::gatewayParams();
        if (empty($params['type']) || !Store::tableExists()) {
            return '';
        }
        $settings = Settings::fromParams($params);
        $platform = new Platform($params, $settings);
        $rows = Store::forInvoice($invoiceId, 10);
        if (!$rows) {
            return '';
        }

        $message = '';
        $token = self::token('check|' . $invoiceId, $settings);
        if (!empty($get['payvify_check']) && $token !== '' && isset($get['payvify_token'])
            && Security::checkAdminToken('check|' . $invoiceId, self::adminId(), (string) session_id(), $settings->adminKeyMaterial(), $get['payvify_token'])) {
            $payments = $payments !== null ? $payments : new Payments($platform);
            $summary = $payments->checkInvoice($invoiceId, 'admin', $now, 5);
            if ($summary['applied']) {
                $message = Html::alert('success', 'Payvify confirmed the payment and it was recorded on this invoice. Reload the page to see it.');
            } elseif ($summary['checked'] === 0) {
                $message = Html::alert('info', 'No open Payvify invoice to check.');
            } else {
                $message = Html::alert('info', 'Checked with Payvify: ' . implode('; ', $summary['messages'] ? $summary['messages'] : $summary['results']) . '.');
            }
            $rows = Store::forInvoice($invoiceId, 10);
        }

        $html = '<div class="payvify-admin-panel" style="margin:15px 0;"><h3 style="margin-top:0;">Payvify crypto payments</h3>' . $message;
        $html .= '<div class="table-responsive"><table class="table table-condensed table-striped"><thead><tr>'
            . '<th scope="col">Payvify invoice</th><th scope="col">Status</th><th scope="col">Asked for</th>'
            . '<th scope="col">Paid with</th><th scope="col">Transaction</th><th scope="col">Created (UTC)</th><th scope="col">Note</th>'
            . '</tr></thead><tbody>';
        $checkable = false;
        foreach ($rows as $row) {
            if (in_array($row['status'], Store::CLAIMABLE, true)) {
                $checkable = true;
            }
            $asked = Money::format($row['amount']) . ' ' . $row['amount_currency'];
            if (strtoupper((string) $row['invoice_currency']) !== strtoupper((string) $row['amount_currency'])) {
                $asked .= ' (for ' . Money::format($row['invoice_amount']) . ' ' . $row['invoice_currency'] . ')';
            }
            $paidWith = trim((isset($row['pay_amount']) ? (string) $row['pay_amount'] : '') . ' ' . (isset($row['coin']) ? (string) $row['coin'] : ''));
            if (!empty($row['network'])) {
                $paidWith .= ($paidWith !== '' ? ' on ' : '') . Rails::networkName($row['network']);
            }
            $html .= '<tr><td><code>' . Html::e($row['payvify_invoice_id']) . '</code></td>'
                . '<td>' . Html::e(self::statusLabel($row['status'])) . '</td>'
                . '<td>' . Html::e($asked) . '</td>'
                . '<td>' . Html::e($paidWith) . '</td>'
                . '<td>' . (!empty($row['tx_hash']) ? '<code style="word-break:break-all;">' . Html::e($row['tx_hash']) . '</code>' : '') . '</td>'
                . '<td>' . Html::e(isset($row['created_at']) ? $row['created_at'] : '') . '</td>'
                . '<td>' . Html::e(isset($row['note']) ? (string) $row['note'] : '') . '</td></tr>';
        }
        $html .= '</tbody></table></div>';
        if ($checkable && $token !== '' && $settings->canPoll()) {
            $href = 'invoices.php?action=edit&id=' . $invoiceId . '&payvify_check=1&payvify_token=' . rawurlencode($token);
            $html .= '<p><a class="btn btn-default btn-sm" href="' . Html::e($href) . '">Check payment status now</a> '
                . 'Asks Payvify for the status and records the payment if it is confirmed and the amount matches.</p>';
        }

        return $html . '</div>';
    }

    /**
     * @param string $status
     *
     * @return string
     */
    public static function statusLabel($status)
    {
        $labels = array(
            'pending' => 'Waiting for payment',
            'confirming' => 'Payment seen, confirming',
            'paid' => 'Paid and recorded',
            'expired' => 'Expired without payment',
            'superseded' => 'Replaced by a newer invoice',
            'review' => 'Needs a manual review',
        );

        return isset($labels[$status]) ? $labels[$status] : (string) $status;
    }

    // ------------------------------------------------------------------
    // Checkout
    // ------------------------------------------------------------------

    /**
     * For the ClientAreaPageCart hook: removes Payvify from the checkout list when
     * it cannot take the cart's currency or the gateway settings are incomplete.
     *
     * @param array $vars the template variables
     *
     * @return array the variables to change (empty: no change)
     */
    public static function cartGateways(array $vars)
    {
        if (!isset($vars['gateways']) || !is_array($vars['gateways'])) {
            return array();
        }
        $found = false;
        foreach ($vars['gateways'] as $key => $gateway) {
            if (self::isPayvify($key, $gateway)) {
                $found = true;
                break;
            }
        }
        if (!$found) {
            return array();
        }
        $params = Platform::gatewayParams();
        $settings = Settings::fromParams($params);
        $platform = new Platform($params, $settings);
        $hide = !$settings->canCreateInvoices();
        if (!$hide) {
            $code = isset($vars['currency']) && is_array($vars['currency']) && isset($vars['currency']['code']) ? (string) $vars['currency']['code'] : '';
            $hide = $code !== '' && !Money::canPay($code, $platform->currencies());
        }
        if (!$hide) {
            return array();
        }
        $filtered = array();
        foreach ($vars['gateways'] as $key => $gateway) {
            if (!self::isPayvify($key, $gateway)) {
                $filtered[$key] = $gateway;
            }
        }

        return array('gateways' => $filtered);
    }

    /**
     * @param mixed $key
     * @param mixed $gateway
     *
     * @return bool
     */
    private static function isPayvify($key, $gateway)
    {
        if ($key === Platform::MODULE) {
            return true;
        }

        return is_array($gateway) && isset($gateway['sysname']) && $gateway['sysname'] === Platform::MODULE;
    }
}
