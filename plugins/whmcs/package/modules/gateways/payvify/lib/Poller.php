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
 * The fallback for blocked webhooks: after each WHMCS cron run, read the status
 * of up to 20 recent Payvify invoices that are still waiting (GET, no key) and
 * apply the answers with the same rules as the webhook.
 *
 * Open invoices (pending, confirming) are checked at most every 4 minutes for
 * 48 hours. Expired and replaced ones, which a late payment can still settle for
 * about 26 hours, are checked once an hour for 27 hours. Paid rows are never
 * checked again. A run stops early after 3 network failures in a row or 50
 * seconds, so it never holds the cron up.
 */
final class Poller
{
    const MAX_PER_RUN = 20;
    const OPEN_WINDOW_SECONDS = 172800;
    const OPEN_INTERVAL_SECONDS = 240;
    const EXPIRED_WINDOW_SECONDS = 97200;
    const EXPIRED_INTERVAL_SECONDS = 3600;
    const MAX_NETWORK_FAILURES = 3;
    const TIME_BUDGET_SECONDS = 50;

    /**
     * Entry point for the AfterCronJob hook.
     *
     * @param int $now
     *
     * @return array|null the summary, or null when there was nothing to do
     */
    public static function runFromCron($now)
    {
        $params = Platform::gatewayParams();
        if (empty($params['type'])) {
            return null;
        }
        $settings = Settings::fromParams($params);
        if (!$settings->canPoll()) {
            return null;
        }
        $platform = new Platform($params, $settings);
        if (!Store::tableExists()) {
            return null;
        }

        return self::run($platform, new Payments($platform), $now);
    }

    /**
     * @param Platform $platform
     * @param Payments $payments
     * @param int $now
     * @param callable|null $clock returns the current Unix time (for the time budget)
     *
     * @return array array('checked', 'applied', 'review', 'expired', 'skipped', 'network_failures', 'stopped')
     */
    public static function run(Platform $platform, Payments $payments, $now, $clock = null)
    {
        $clock = is_callable($clock) ? $clock : 'time';
        $started = (int) call_user_func($clock);
        $summary = array('checked' => 0, 'applied' => 0, 'review' => 0, 'expired' => 0, 'skipped' => 0, 'network_failures' => 0, 'stopped' => '');

        $rows = Store::candidates(
            Store::OPEN,
            Store::time($now - self::OPEN_WINDOW_SECONDS),
            Store::time($now - self::OPEN_INTERVAL_SECONDS),
            self::MAX_PER_RUN * 3
        );
        $rows = array_merge($rows, Store::candidates(
            array('expired', 'superseded'),
            Store::time($now - self::EXPIRED_WINDOW_SECONDS),
            Store::time($now - self::EXPIRED_INTERVAL_SECONDS),
            self::MAX_PER_RUN * 3
        ));

        $failures = 0;
        $exists = array();
        foreach ($rows as $row) {
            if ($summary['checked'] >= self::MAX_PER_RUN) {
                break;
            }
            if ((int) call_user_func($clock) - $started > self::TIME_BUDGET_SECONDS) {
                $summary['stopped'] = 'time budget';
                break;
            }
            $invoiceId = (int) $row['whmcs_invoice_id'];
            if (!array_key_exists($invoiceId, $exists)) {
                $exists[$invoiceId] = $platform->invoiceExists($invoiceId);
            }
            if (!$exists[$invoiceId]) {
                // Deleted in WHMCS: nothing to record it on.
                Store::update($row['id'], array('last_checked_at' => Store::time($now)), $now);
                $summary['skipped']++;
                continue;
            }
            // An invoice paid or cancelled in WHMCS is still checked: a crypto payment
            // that arrives for it anyway is noted for review (or closed, when WHMCS
            // already recorded this very transaction).
            $result = $payments->refresh($row, 'poll', $now);
            $summary['checked']++;
            if ($result['result'] === 'unreachable') {
                $failures++;
                $summary['network_failures']++;
                if ($failures >= self::MAX_NETWORK_FAILURES) {
                    $summary['stopped'] = 'Payvify could not be reached';
                    break;
                }
                continue;
            }
            $failures = 0;
            if ($result['result'] === 'applied') {
                $summary['applied']++;
            } elseif ($result['result'] === 'review') {
                $summary['review']++;
            } elseif ($result['result'] === 'expired') {
                $summary['expired']++;
            }
        }

        if ($summary['checked'] > 0 || $summary['skipped'] > 0) {
            $platform->debug('Payment check after cron', $summary);
        }
        // Noted at most about once an hour (in the first minutes of the hour), so a
        // firewall that blocks payvify.io does not fill the Activity Log.
        if ($summary['stopped'] === 'Payvify could not be reached' && (int) gmdate('i', (int) $now) < 5) {
            $platform->logActivity('Payvify: the payment check after the WHMCS cron stopped because Payvify could not be reached from this server. Check that outgoing HTTPS connections to the Payvify URL are allowed.');
        }

        return $summary;
    }
}
