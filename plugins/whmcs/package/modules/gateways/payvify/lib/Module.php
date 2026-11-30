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
 * What the gateway module functions in modules/gateways/payvify.php return.
 */
final class Module
{
    const VERSION = '1.0.0';
    const DISPLAY_NAME = 'Payvify Crypto Payments';

    /**
     * payvify_MetaData()
     *
     * @return array
     */
    public static function metaData()
    {
        return array(
            'DisplayName' => self::DISPLAY_NAME,
            'APIVersion' => '1.1',
            'DisableLocalCreditCardInput' => true,
            'TokenisedStorage' => false,
        );
    }

    /**
     * payvify_config(): the settings in Configuration > System Settings > Payment Gateways.
     * WHMCS adds its own "Display Name" (the title clients see at checkout,
     * "Pay with crypto" by default) and "Show on Order Form" fields.
     *
     * @return array
     */
    public static function config()
    {
        return array(
            'FriendlyName' => array(
                'Type' => 'System',
                'Value' => Settings::DEFAULT_TITLE,
            ),
            'UsageNotes' => array(
                'Type' => 'System',
                'Value' => self::usageNotes(),
            ),
            'apiKey' => array(
                'FriendlyName' => 'API key',
                'Type' => 'password',
                'Size' => '64',
                'Default' => '',
                'Description' => 'From Dashboard > Developers on payvify.io. It starts with pvf_live_.',
            ),
            'webhookSecret' => array(
                'FriendlyName' => 'Webhook secret',
                'Type' => 'password',
                'Size' => '64',
                'Default' => '',
                'Description' => 'From Dashboard > Developers on payvify.io. It starts with whsec_. Payvify signs every webhook with it.',
            ),
            'apiBase' => array(
                'FriendlyName' => 'Payvify URL',
                'Type' => 'text',
                'Size' => '40',
                'Default' => Settings::DEFAULT_API_BASE,
                'Description' => 'Leave it as https://payvify.io.',
            ),
            'coins' => array(
                'FriendlyName' => 'Coins offered',
                'Type' => 'dropdown',
                'Options' => Rails::options(),
                'Default' => Rails::CUSTOMER_CHOICE,
                'Description' => 'By default the client chooses the coin on the Payvify payment page, from the coins that have a payout address on your store. Choose one pair to offer only that coin.',
            ),
            'description' => array(
                'FriendlyName' => 'Description',
                'Type' => 'textarea',
                'Rows' => '3',
                'Cols' => '60',
                'Default' => Settings::DEFAULT_DESCRIPTION,
                'Description' => 'Shown above the Pay now button on the invoice. Plain text.',
            ),
            'debug' => array(
                'FriendlyName' => 'Debug log',
                'Type' => 'yesno',
                'Description' => 'Write API requests and answers to Utilities > Logs > Module Log (turn on its debug logging too). The API key and webhook secret are never logged.',
            ),
        );
    }

    /**
     * payvify_config_validate(): refuses values that cannot work, when the admin saves.
     *
     * @param array $params
     *
     * @throws \Exception
     */
    public static function validateConfig(array $params)
    {
        $errors = Settings::validationErrors($params);
        if (!$errors) {
            return;
        }
        $message = implode(' ', $errors);
        if (class_exists('WHMCS\\Exception\\Module\\InvalidConfiguration')) {
            throw new \WHMCS\Exception\Module\InvalidConfiguration($message);
        }
        throw new \InvalidArgumentException($message);
    }

    /**
     * payvify_link(): what the client sees on an unpaid invoice.
     *
     * @param array $params
     *
     * @return string HTML
     */
    public static function link(array $params)
    {
        try {
            $invoiceId = isset($params['invoiceid']) ? (int) $params['invoiceid'] : 0;
            if ($invoiceId <= 0) {
                return '';
            }
            $settings = Settings::fromParams($params + array('type' => 'Invoices'));
            $platform = new Platform($params, $settings);
            $flash = Entry::takeFlash($invoiceId);
            if (!$settings->canCreateInvoices() || $platform->systemUrl() === '') {
                return Html::unavailable(Payments::MSG_UNAVAILABLE, $flash);
            }
            $invoice = $platform->invoice($invoiceId);
            if ($invoice !== null && $invoice['currency'] !== null && !Money::canPay($invoice['currency']['code'], $platform->currencies())) {
                return Html::unavailable('Crypto payment is not available for invoices in ' . $invoice['currency']['code'] . '. Please choose another payment method.', $flash);
            }
            $notice = '';
            $label = isset($params['langpaynow']) && is_string($params['langpaynow']) && trim($params['langpaynow']) !== ''
                ? Settings::cleanText($params['langpaynow'], 60)
                : 'Pay now';
            if (Store::tableExists()) {
                foreach (Store::forInvoice($invoiceId, 3) as $row) {
                    if ($row['status'] === 'confirming') {
                        $notice = 'We have seen your crypto payment on the network and are waiting for confirmations. This invoice is marked paid automatically once it is confirmed.';
                        $label = 'View payment status';
                        break;
                    }
                    if ($row['status'] === 'review') {
                        $notice = Payments::MSG_IN_REVIEW;
                        break;
                    }
                }
            }

            return Html::payForm(array(
                'action' => $platform->payUrl(),
                'invoiceid' => $invoiceId,
                'token' => Security::linkToken('pay', $invoiceId, $settings->webhookSecret),
                'label' => $label,
                'description' => $settings->description,
                'flash' => $flash,
                'notice' => $notice,
            ));
        } catch (\Throwable $e) {
            return Html::unavailable(Payments::MSG_UNAVAILABLE);
        }
    }

    /**
     * The notes at the top of the gateway settings: the webhook address, how
     * payments are detected, currency handling, problems with the saved values
     * and the Test connection link.
     *
     * @return string HTML
     */
    public static function usageNotes()
    {
        // getGatewayVariables() may load this module's configuration again: never recurse.
        static $building = false;
        if ($building) {
            return '';
        }
        $building = true;
        try {
            return self::buildUsageNotes();
        } finally {
            $building = false;
        }
    }

    /**
     * @return string HTML
     */
    private static function buildUsageNotes()
    {
        try {
            $params = Platform::gatewayParams();
            $settings = Settings::fromParams($params);
            $platform = new Platform($params, $settings);
            $system = $platform->systemUrl();

            $html = '<p>Clients see the Display Name at checkout (for example "' . Html::e(Settings::DEFAULT_TITLE) . '"). '
                . 'Each invoice is sent to Payvify with the webhook address below, so there is nothing to paste in Payvify. '
                . 'Allow this address in your firewall or Cloudflare rules (POST, no login, no challenge):</p>';
            $html .= '<p><code>' . Html::e($system !== '' ? $platform->callbackUrl() : 'Set the System URL in Configuration > System Settings > General Settings first.') . '</code></p>';
            $html .= '<p>Payments are also checked when the client returns from the payment page and after each WHMCS cron run (keep the cron running every 5 minutes), so an invoice is marked paid even when a webhook is blocked.</p>';

            $warnings = array();
            if (!empty($params['type'])) {
                $warnings = $settings->problems;
            }
            if ($system !== '' && stripos($system, 'https://') !== 0) {
                $warnings[] = 'The WHMCS System URL does not use https. Payvify webhooks and the return page should use https.';
            }
            if ($warnings) {
                $html .= '<p><strong>To fix:</strong></p><ul>';
                foreach ($warnings as $warning) {
                    $html .= '<li>' . Html::e($warning) . '</li>';
                }
                $html .= '</ul>';
            }

            $html .= self::currencyNotes($platform);

            if (!empty($params['type'])) {
                $html .= AdminUi::testConnectionBlock($settings);
            }

            return $html;
        } catch (\Throwable $e) {
            return '<p>Payments are sent to Payvify with the webhook address modules/gateways/callback/payvify.php under your WHMCS System URL.</p>';
        }
    }

    /**
     * @param Platform $platform
     *
     * @return string HTML
     */
    private static function currencyNotes(Platform $platform)
    {
        $currencies = $platform->currencies();
        if (!$currencies) {
            return '';
        }
        $native = array();
        $converted = array();
        $blocked = array();
        foreach ($currencies as $currency) {
            $code = $currency['code'];
            if ($code === '') {
                continue;
            }
            if (Money::isNative($code)) {
                $native[] = $code;
                continue;
            }
            $amount = Money::invoiceAmount(100, $code, $currencies);
            if ($amount === null) {
                $blocked[] = $code;
            } else {
                $converted[] = $code . ' to ' . $amount['amount_currency'];
            }
        }
        $parts = array();
        if ($native) {
            $parts[] = 'Invoices in ' . implode(' and ', $native) . ' are sent as they are.';
        }
        if ($converted) {
            $parts[] = 'Invoices in other currencies are converted with the rates in Configuration > System Settings > Currencies (' . implode(', ', $converted) . '), and the payment is recorded in the invoice currency.';
        }
        $html = $parts ? '<p>' . Html::e(implode(' ', $parts)) . '</p>' : '';
        if ($blocked) {
            $html .= Html::alert('warning', 'Invoices in ' . implode(', ', $blocked) . ' cannot be paid with Payvify, because neither USD nor EUR has an exchange rate in Configuration > System Settings > Currencies. The gateway is hidden at checkout for those currencies.');
        }

        return $html;
    }
}
