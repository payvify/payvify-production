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
 * Starting a payment and recording what Payvify reports. The webhook, the
 * return page, the cron check and the admin check all apply a report through
 * applyReport(), so every path follows the same rules:
 *
 *   paid       the amount must match what was asked for (0.01 tolerance); the
 *              payment is recorded once, in the invoice currency, with the
 *              transaction hash as the WHMCS transaction id
 *   expired    note "Payvify invoice expired without payment"; the invoice stays unpaid
 *   pending, confirming  nothing is recorded
 *
 * Anything unusual (another amount, an invoice already paid or cancelled) is
 * written to the Activity Log and the Gateway Log for a manual review and
 * nothing is changed on the invoice.
 */
final class Payments
{
    const MSG_UNAVAILABLE = 'Crypto payment is not available right now. Please choose another payment method.';
    const MSG_START_FAILED = 'We could not start the crypto payment. Please try again or choose another payment method.';
    const MSG_NOT_PAYABLE = 'This invoice cannot be paid online at the moment. Please contact us if you think this is wrong.';
    const MSG_IN_REVIEW = 'We received a crypto payment for this invoice that our team needs to check, so it is not marked paid yet. Please contact us before paying again.';
    const NOTE_EXPIRED = 'Payvify invoice expired without payment';

    /** An open invoice is reused only while it has at least this long to run. */
    const REUSE_MIN_SECONDS_LEFT = 120;

    /** A payment can still settle an expired Payvify invoice for about 26 hours. */
    const GRACE_SECONDS = 93600;

    /** Invoices older than this are no longer checked. */
    const CHECK_WINDOW_SECONDS = 172800;

    /** @var Platform */
    private $platform;

    /** @var Settings */
    private $settings;

    /** @var ApiClient */
    private $api;

    /** @var callable|null called once a payment is claimed, right before WHMCS records it */
    private $beforeRecording = null;

    /** @var array|null the row being recorded right now (see releaseInFlight) */
    private static $inFlight = null;

    /** @var bool */
    private static $shutdownRegistered = false;

    /**
     * @param Platform $platform
     * @param ApiClient|null $api
     */
    public function __construct(Platform $platform, ?ApiClient $api = null)
    {
        $this->platform = $platform;
        $this->settings = $platform->settings();
        $this->api = $api !== null ? $api : new ApiClient($this->settings->apiBase, $this->settings->apiKey, $platform->apiLogger());
    }

    /**
     * The webhook uses this to answer Payvify before WHMCS records the payment:
     * recording runs the invoice-paid automation (provisioning, emails), which can
     * take longer than the 8 seconds Payvify waits.
     *
     * @param callable|null $callback
     */
    public function onBeforeRecording($callback)
    {
        $this->beforeRecording = is_callable($callback) ? $callback : null;
    }

    /**
     * Shutdown handler: when the script stopped while WHMCS was recording a
     * payment, the claimed row goes back to its previous status so the payment is
     * checked again (tblaccounts tells whether WHMCS recorded it before stopping).
     */
    public static function releaseInFlight()
    {
        $inFlight = self::$inFlight;
        if ($inFlight === null) {
            return;
        }
        self::$inFlight = null;
        try {
            Store::transition($inFlight['id'], array('paid'), $inFlight['release'], time());
            if (function_exists('logActivity')) {
                logActivity('Payvify: recording the crypto payment for invoice #' . (int) $inFlight['invoice'] . ' stopped unexpectedly. It is checked again on the next status check and recorded once.');
            }
        } catch (\Throwable $e) {
            // Nothing more can be done during shutdown.
        }
    }

    // ------------------------------------------------------------------
    // Starting a payment (pay.php)
    // ------------------------------------------------------------------

    /**
     * The client clicked Pay now: reuse the open Payvify invoice for this
     * balance, or create one.
     *
     * @param int $invoiceId
     * @param int $now
     *
     * @return array array('ok' => bool, 'redirect' => string, 'message' => string (for the client, may be ""),
     *               'created' => bool)
     */
    public function start($invoiceId, $now)
    {
        $invoiceId = (int) $invoiceId;
        $invoiceUrl = $this->platform->invoiceUrl($invoiceId);
        if (!$this->settings->canCreateInvoices()) {
            $this->platform->logActivity('Payvify: a client could not pay invoice #' . $invoiceId . ' because the gateway settings are incomplete. ' . implode(' ', $this->settings->problems));

            return self::outcome(false, $invoiceUrl, self::MSG_UNAVAILABLE);
        }
        if ($this->platform->systemUrl() === '') {
            $this->platform->logActivity('Payvify: invoice #' . $invoiceId . ' could not be paid because the WHMCS System URL is not set (Configuration > System Settings > General Settings).');

            return self::outcome(false, $invoiceUrl, self::MSG_UNAVAILABLE);
        }

        $invoice = $this->platform->invoice($invoiceId);
        if ($invoice === null) {
            return self::outcome(false, $this->platform->invoicesUrl(), 'This invoice was not found.');
        }
        if ($invoice['status'] === 'Paid') {
            return self::outcome(true, $invoiceUrl . '&paymentsuccess=true', '');
        }
        if (!in_array($invoice['status'], Platform::PAYABLE_STATUSES, true) || $invoice['balance'] < 0.01) {
            return self::outcome(false, $invoiceUrl, self::MSG_NOT_PAYABLE);
        }
        $currency = $invoice['currency'];
        $amount = $currency !== null ? Money::invoiceAmount($invoice['balance'], $currency['code'], $this->platform->currencies()) : null;
        if ($amount === null) {
            $code = $currency !== null ? $currency['code'] : 'an unknown currency';
            $this->platform->logActivity('Payvify: invoice #' . $invoiceId . ' is in ' . $code . ', which cannot be converted to USD or EUR. Add USD (or EUR) with an exchange rate in Configuration > System Settings > Currencies.', $invoice['userid']);

            return self::outcome(false, $invoiceUrl, 'Crypto payment is not available for invoices in ' . $code . '. Please choose another payment method.');
        }
        if ($amount['amount'] < 0.1) {
            return self::outcome(false, $invoiceUrl, 'The amount due is too small to pay in crypto. Please choose another payment method.');
        }

        Store::ensureTable();
        $reused = $this->reuse($invoice, $now);
        if ($reused !== null) {
            return $reused;
        }

        return $this->create($invoice, $amount, $now);
    }

    /**
     * @param array $invoice
     * @param int $now
     *
     * @return array|null an outcome, or null when a new Payvify invoice is needed
     */
    private function reuse(array $invoice, $now)
    {
        $invoiceUrl = $this->platform->invoiceUrl($invoice['id']);
        foreach (Store::forInvoice($invoice['id'], 5) as $row) {
            if (!in_array($row['status'], Store::OPEN, true)) {
                continue;
            }
            $created = Store::toUnix($row['created_at']);
            if ($created === null || $created < $now - self::GRACE_SECONDS) {
                continue;
            }
            // Always ask Payvify first: the webhook may not have arrived, and a payment
            // that was already seen must never be replaced by a second invoice.
            $check = $this->refresh($row, 'pay', $now, 6);
            if ($check['result'] === 'applied' || $check['result'] === 'already_applied') {
                return self::outcome(true, $invoiceUrl . '&paymentsuccess=true', '');
            }
            if ($check['result'] === 'review') {
                // Money arrived that could not be recorded automatically: never ask for it twice.
                return self::outcome(false, $invoiceUrl, self::MSG_IN_REVIEW);
            }
            $status = $check['status'];
            $unknown = $check['result'] === 'unreachable' || $check['result'] === 'error';
            if ($status === 'confirming' || ($unknown && $row['status'] === 'confirming')) {
                return self::outcome(true, $row['payment_url'], '');
            }
            $expires = Store::toUnix($row['expires_at']);
            $sameBalance = strtoupper((string) $row['invoice_currency']) === $invoice['currency']['code']
                && Money::matches($row['invoice_amount'], $invoice['balance']);
            if (($status === 'pending' || $unknown) && $sameBalance && $expires !== null && $expires - $now >= self::REUSE_MIN_SECONDS_LEFT) {
                return self::outcome(true, $row['payment_url'], '');
            }
            // Expired, about to expire, made for another balance or unknown to Payvify:
            // a new invoice is needed (the old one stays payable and is marked superseded).
        }

        return null;
    }

    /**
     * @param array $invoice
     * @param array $amount Money::invoiceAmount()
     * @param int $now
     *
     * @return array
     */
    private function create(array $invoice, array $amount, $now)
    {
        $invoiceId = (int) $invoice['id'];
        $invoiceUrl = $this->platform->invoiceUrl($invoiceId);
        // A new Payvify invoice replaces the latest one (expired, about to expire, made
        // for another balance). Naming it makes this request differ from the one that
        // created it, so Payvify does not hand the old invoice back.
        $latest = Store::forInvoice($invoiceId, 1);
        $replaces = $latest ? (string) $latest[0]['payvify_invoice_id'] : '';
        $body = $this->invoiceBody($invoice, $amount, $replaces);
        $response = $this->api->createInvoice($body);
        $data = $response['data'];
        // 201: a new invoice. 200: Payvify handed back the invoice it already holds open
        // for exactly this request (a repeated or concurrent click).
        $valid = in_array($response['status'], array(200, 201), true)
            && is_array($data)
            && isset($data['invoice_id']) && Security::isValidInvoiceId($data['invoice_id'])
            && isset($data['payment_url']) && Settings::isSafeRedirectUrl($data['payment_url']);
        if (!$valid) {
            $detail = $response['network_error']
                ? 'Payvify could not be reached: ' . $response['error']
                : 'HTTP ' . $response['status'] . ($response['error'] !== '' ? ': ' . $response['error'] : '');
            if (!$response['network_error'] && in_array($response['status'], array(200, 201), true)) {
                $detail .= ' (the answer had no valid invoice_id or payment_url)';
            }
            $this->platform->logGateway(array(
                'event' => 'Create Payvify invoice',
                'invoice' => $invoiceId,
                'amount' => Money::format($amount['amount']) . ' ' . $amount['amount_currency'],
                'result' => $detail,
            ), 'Error');
            $this->platform->logActivity('Payvify could not create a crypto invoice for invoice #' . $invoiceId . ': ' . $detail, $invoice['userid']);

            return self::outcome(false, $invoiceUrl, self::MSG_START_FAILED);
        }
        $mismatch = self::answerMismatch($data, $body);
        if ($mismatch === '') {
            $known = Store::findByPayvifyId($data['invoice_id']);
            if ($known !== null && (int) $known['whmcs_invoice_id'] !== $invoiceId) {
                $mismatch = 'this installation holds it for invoice #' . (int) $known['whmcs_invoice_id'];
            }
        }
        if ($mismatch !== '') {
            $detail = 'Payvify answered with invoice ' . Settings::cleanText($data['invoice_id'], 80) . ', but ' . $mismatch
                . '. It was not used. Each WHMCS installation or shop must use its own Payvify store and API key (Dashboard > Developers on payvify.io).';
            $this->platform->logGateway(array(
                'event' => 'Create Payvify invoice',
                'invoice' => $invoiceId,
                'amount' => Money::format($amount['amount']) . ' ' . $amount['amount_currency'],
                'result' => $detail,
            ), 'Error');
            $this->platform->logActivity('Payvify could not create a crypto invoice for invoice #' . $invoiceId . ': ' . $detail, $invoice['userid']);

            return self::outcome(false, $invoiceUrl, self::MSG_START_FAILED);
        }

        $expiresAt = isset($data['expires_at']) ? Security::parseTimestamp($data['expires_at']) : null;
        if ($expiresAt === null) {
            $expiresAt = $now + 30 * 60;
        }
        $known = Store::findByPayvifyId($data['invoice_id']);
        if ($known !== null) {
            // Payvify handed back an invoice this WHMCS invoice already has: nothing was
            // created. Payvify holds it open, so it is pending again with Payvify's expiry.
            if (in_array($known['status'], array('pending', 'expired', 'superseded'), true)) {
                Store::update($known['id'], array('status' => 'pending', 'expires_at' => Store::time($expiresAt)), $now);
            }
            Store::supersedeOthers($invoiceId, (int) $known['id'], $now);
            $this->platform->debug('Payvify invoice handed back', array(
                'invoice' => $invoiceId,
                'payvify_invoice_id' => $data['invoice_id'],
                'http_status' => $response['status'],
            ));

            return self::outcome(true, $data['payment_url'], '', false);
        }
        $row = array(
            'whmcs_invoice_id' => $invoiceId,
            'payvify_invoice_id' => $data['invoice_id'],
            'payment_url' => $data['payment_url'],
            'expires_at' => Store::time($expiresAt),
            'amount' => $amount['amount'],
            'amount_currency' => $amount['amount_currency'],
            'rate' => round($amount['rate'], 12),
            'invoice_amount' => $invoice['balance'],
            'invoice_currency' => $invoice['currency']['code'],
            'status' => 'pending',
            'last_checked_at' => Store::time($now),
            'created_at' => Store::time($now),
            'updated_at' => Store::time($now),
        );
        try {
            $rowId = Store::insert($row);
        } catch (\Exception $e) {
            // A concurrent click stored the same invoice a moment earlier (unique id).
            $existing = Store::findByPayvifyId($data['invoice_id']);
            if ($existing === null || (int) $existing['whmcs_invoice_id'] !== $invoiceId) {
                $this->platform->logActivity('Payvify: the crypto invoice ' . $data['invoice_id'] . ' for invoice #' . $invoiceId . ' could not be saved: ' . Settings::cleanText($e->getMessage(), 200), $invoice['userid']);

                return self::outcome(false, $invoiceUrl, self::MSG_START_FAILED);
            }
            $rowId = (int) $existing['id'];
        }
        Store::supersedeOthers($invoiceId, $rowId, $now);
        $created = $response['status'] === 201;
        $this->platform->debug($created ? 'Payvify invoice created' : 'Payvify invoice already open at Payvify, now stored', array(
            'invoice' => $invoiceId,
            'payvify_invoice_id' => $data['invoice_id'],
            'amount' => Money::format($amount['amount']) . ' ' . $amount['amount_currency'],
            'converted_from' => $amount['converted'] ? Money::format($invoice['balance']) . ' ' . $invoice['currency']['code'] : '',
        ));

        return self::outcome(true, $data['payment_url'], '', $created);
    }

    /**
     * Checks that the invoice in an answer to POST /api/v1/invoices (201 for a new
     * invoice, 200 when Payvify hands back the open invoice of a repeated request)
     * belongs to the WHMCS invoice and the installation the request was for: the
     * same order_id, and the same store_url, order_ref and platform when the answer
     * carries metadata. Two installations that share one API key send the same
     * invoice numbers, so an invoice of the other one must never be used.
     *
     * @param array $answer
     * @param array $request
     *
     * @return string '' when the invoice belongs to the request, otherwise why it does not
     */
    public static function answerMismatch(array $answer, array $request)
    {
        $sent = isset($request['order_id']) ? (string) $request['order_id'] : '';
        $got = isset($answer['order_id']) && is_scalar($answer['order_id']) && !is_bool($answer['order_id']) ? (string) $answer['order_id'] : '';
        if ($sent === '' || $got !== $sent) {
            return $got === '' ? 'the answer names no order' : 'it is the invoice of order ' . Settings::cleanText($got, 128) . ', not ' . $sent;
        }
        if (isset($answer['metadata'], $request['metadata']) && is_array($answer['metadata']) && is_array($request['metadata'])) {
            foreach (array('store_url', 'order_ref', 'platform') as $key) {
                if (!isset($answer['metadata'][$key], $request['metadata'][$key]) || !is_scalar($answer['metadata'][$key])) {
                    continue;
                }
                if ((string) $answer['metadata'][$key] !== (string) $request['metadata'][$key]) {
                    return 'its ' . $key . ' is ' . Settings::cleanText((string) $answer['metadata'][$key], 200) . ', not ' . Settings::cleanText((string) $request['metadata'][$key], 200);
                }
            }
        }

        return '';
    }

    /**
     * The JSON body of POST /api/v1/invoices.
     *
     * @param array $invoice
     * @param array $amount
     * @param string $replaces the Payvify invoice the new one replaces ('' for the first)
     *
     * @return array
     */
    public function invoiceBody(array $invoice, array $amount, $replaces = '')
    {
        $invoiceId = (int) $invoice['id'];
        $ref = $invoice['invoicenum'] !== '' ? $invoice['invoicenum'] : (string) $invoiceId;
        $company = $this->platform->companyName();
        $description = 'Invoice #' . $ref . ($company !== '' ? ' at ' . $company : '');
        $metadata = array(
            'platform' => 'whmcs',
            'platform_version' => $this->platform->whmcsVersion(),
            'plugin_version' => Module::VERSION,
            'order_ref' => $ref,
            'store_url' => $this->platform->systemUrl(),
        );
        if ($amount['converted']) {
            $metadata['invoice_currency'] = $invoice['currency']['code'];
            $metadata['invoice_amount'] = Money::format($invoice['balance']);
            $metadata['exchange_rate'] = (string) round($amount['rate'], 10);
        }
        if (is_string($replaces) && Security::isValidInvoiceId($replaces)) {
            $metadata['replaces_invoice'] = $replaces;
        }
        $body = array(
            'amount' => Money::round($amount['amount']),
            'amount_currency' => $amount['amount_currency'],
            'order_id' => (string) $invoiceId,
            'description' => Settings::truncate($description, 240),
            'callback_url' => $this->platform->callbackUrl(),
            'success_url' => $this->platform->returnUrl($invoiceId, Security::linkToken('return', $invoiceId, $this->settings->webhookSecret)),
            'metadata' => $metadata,
        );
        $pair = Rails::split($this->settings->coins);
        if ($pair !== null) {
            $body['network'] = $pair['network'];
            $body['currency'] = $pair['currency'];
        }

        return $body;
    }

    // ------------------------------------------------------------------
    // Checking and applying what Payvify reports
    // ------------------------------------------------------------------

    /**
     * Checks the open Payvify invoices of one WHMCS invoice (return page, admin check).
     *
     * @param int $invoiceId
     * @param string $source "return" or "admin"
     * @param int $now
     * @param int $maxRows
     *
     * @return array array('applied' => bool, 'statuses' => string[] (Payvify statuses), 'results' => string[]
     *               (applyReport results), 'messages' => string[], 'checked' => int)
     */
    public function checkInvoice($invoiceId, $source, $now, $maxRows = 3)
    {
        $summary = array('applied' => false, 'statuses' => array(), 'results' => array(), 'messages' => array(), 'checked' => 0);
        if (!$this->settings->canPoll() || !Store::tableExists()) {
            return $summary;
        }
        foreach (Store::forInvoice($invoiceId, 10) as $row) {
            if ($summary['checked'] >= $maxRows) {
                break;
            }
            if (!in_array($row['status'], Store::CLAIMABLE, true)) {
                continue;
            }
            $created = Store::toUnix($row['created_at']);
            if ($created === null || $created < $now - self::CHECK_WINDOW_SECONDS) {
                continue;
            }
            $result = $this->refresh($row, $source, $now, 8);
            $summary['checked']++;
            $summary['results'][] = $result['result'];
            if ($result['status'] !== null) {
                $summary['statuses'][] = $result['status'];
            }
            if ($result['message'] !== '') {
                $summary['messages'][] = $row['payvify_invoice_id'] . ': ' . $result['message'];
            }
            if ($result['result'] === 'applied') {
                $summary['applied'] = true;
                break;
            }
        }

        return $summary;
    }

    /**
     * Reads one Payvify invoice and applies the answer.
     *
     * @param array $row a Store row
     * @param string $source "poll", "return", "pay" or "admin"
     * @param int $now
     * @param int $timeout
     *
     * @return array array('result' => string, 'status' => string|null (Payvify status), 'message' => string)
     */
    public function refresh(array $row, $source, $now, $timeout = ApiClient::STATUS_TIMEOUT)
    {
        if (!$this->settings->hasValidApiBase()) {
            return self::result('error', 'The Payvify URL is not valid.');
        }
        $response = $this->api->getInvoice((string) $row['payvify_invoice_id'], $timeout);
        Store::update($row['id'], array('last_checked_at' => Store::time($now)), $now);
        if ($response['network_error']) {
            return self::result('unreachable', 'Payvify could not be reached: ' . $response['error']);
        }
        if ($response['status'] === 404) {
            return self::result('not_found', 'Payvify does not know this invoice (404). Check the Payvify URL setting.');
        }
        $data = $response['data'];
        if ($response['status'] !== 200 || !is_array($data)) {
            return self::result('error', 'Payvify answered HTTP ' . $response['status'] . '.');
        }
        if (!isset($data['invoice_id']) || $data['invoice_id'] !== $row['payvify_invoice_id']
            || (isset($data['order_id']) && is_scalar($data['order_id']) && (string) $data['order_id'] !== (string) $row['whmcs_invoice_id'])) {
            return self::result('error', 'Payvify answered for another invoice; the answer was ignored.');
        }
        $applied = $this->applyReport($row, $data, $source, $now);
        $applied['status'] = isset($data['status']) && is_string($data['status']) ? $data['status'] : null;

        return $applied;
    }

    /**
     * Applies a webhook body or a status answer to one Store row.
     *
     * @param array $row
     * @param array $report
     * @param string $source "webhook", "poll", "return", "pay" or "admin"
     * @param int $now
     *
     * @return array array('result' => applied|already_applied|review|expired|confirming|pending|ignored|error,
     *               'status' => null, 'message' => string)
     */
    public function applyReport(array $row, array $report, $source, $now)
    {
        $status = isset($report['status']) && is_string($report['status']) ? $report['status'] : '';
        if ($status === 'paid') {
            return $this->applyPaid($row, $report, $source, $now);
        }
        if ($status === 'expired') {
            return $this->applyExpired($row, $report, $source, $now);
        }
        if ($status === 'confirming') {
            $changes = array('status' => 'confirming') + self::coinFields($report);
            Store::transition($row['id'], array('pending', 'expired', 'superseded'), $changes, $now);

            return self::result('confirming', '');
        }
        if ($status === 'pending') {
            return self::result('pending', '');
        }

        return self::result('ignored', 'Unknown status from Payvify; nothing was changed.');
    }

    /**
     * @param array $row
     * @param array $report
     * @param string $source
     * @param int $now
     *
     * @return array
     */
    private function applyPaid(array $row, array $report, $source, $now)
    {
        $invoiceId = (int) $row['whmcs_invoice_id'];
        if ($row['status'] === 'paid') {
            return self::result('already_applied', 'The payment was already recorded.');
        }
        if ($row['status'] === 'review') {
            return self::result('review', 'This payment is already waiting for a manual review.');
        }
        $txHash = isset($report['tx_hash']) && is_string($report['tx_hash']) ? trim($report['tx_hash']) : '';
        if (!Security::isValidTxHash($txHash)) {
            return $this->flagReview($row, $report, $source, $now, 'Payvify reported the invoice as paid without a usable transaction hash.', 0);
        }
        $check = Money::checkReport($report, $row['amount'], $row['amount_currency']);
        if (!$check['ok']) {
            return $this->flagReview($row, $report, $source, $now, 'The paid amount does not match: ' . $check['reason'], 0);
        }
        $invoice = $this->platform->invoice($invoiceId);
        if ($invoice === null) {
            return $this->flagReview($row, $report, $source, $now, 'The WHMCS invoice #' . $invoiceId . ' no longer exists.', 0);
        }
        $alreadyRecorded = $this->platform->transactionExists($txHash);
        if ($invoice['status'] === 'Paid' || !in_array($invoice['status'], Platform::PAYABLE_STATUSES, true)) {
            if ($alreadyRecorded) {
                Store::transition($row['id'], Store::CLAIMABLE, array('status' => 'paid', 'tx_hash' => $txHash) + self::coinFields($report), $now);

                return self::result('already_applied', 'The payment was already recorded.');
            }
            $reason = $invoice['status'] === 'Paid'
                ? 'The invoice was already paid when this crypto payment arrived, so it was not recorded again. Refund the customer from your wallet or add the amount as credit.'
                : 'The invoice is ' . Settings::cleanText($invoice['status'], 40) . ', so the crypto payment was not recorded. Review it and refund or reopen the invoice.';

            return $this->flagReview($row, $report, $source, $now, $reason, $invoice['userid']);
        }
        if ($alreadyRecorded) {
            Store::transition($row['id'], Store::CLAIMABLE, array('status' => 'paid', 'tx_hash' => $txHash) + self::coinFields($report), $now);

            return self::result('already_applied', 'A transaction with this hash is already recorded in WHMCS.');
        }
        if ($source === 'webhook') {
            $this->platform->checkCallbackTransaction($txHash);
        }

        // Claim the row first, so a webhook and a status check never record the payment twice.
        $previous = (string) $row['status'];
        $claimed = Store::transition($row['id'], Store::CLAIMABLE, array('status' => 'paid', 'tx_hash' => $txHash) + self::coinFields($report), $now);
        if (!$claimed) {
            $fresh = Store::find($row['id']);
            if ($fresh !== null && $fresh['status'] === 'paid') {
                return self::result('already_applied', 'The payment was already recorded.');
            }

            return self::result('review', 'The payment is waiting for a manual review.');
        }

        // If PHP stops inside addInvoicePayment (a fatal error in provisioning, a time
        // limit), the shutdown handler hands the row back, and the next check records
        // the payment, or sees in tblaccounts that WHMCS already has it.
        $release = array('status' => $previous, 'tx_hash' => isset($row['tx_hash']) ? $row['tx_hash'] : null);
        self::$inFlight = array('id' => (int) $row['id'], 'invoice' => $invoiceId, 'release' => $release);
        if (!self::$shutdownRegistered) {
            register_shutdown_function(array(__CLASS__, 'releaseInFlight'));
            self::$shutdownRegistered = true;
        }
        if ($this->beforeRecording !== null) {
            try {
                call_user_func($this->beforeRecording);
            } catch (\Throwable $e) {
                // Answering early is an optimisation only.
            }
        }
        $error = '';
        try {
            $ok = $this->platform->addPayment($invoiceId, $txHash, (float) $row['invoice_amount']);
        } catch (\Throwable $e) {
            $ok = false;
            $error = Settings::cleanText($e->getMessage(), 200);
        }
        self::$inFlight = null;
        if (!$ok) {
            Store::transition($row['id'], array('paid'), $release, $now);
            $this->platform->logGateway(self::logData($row, $report, $source) + array('result' => 'WHMCS did not record the payment. ' . $error), 'Error');
            $this->platform->logActivity('Payvify: the crypto payment for invoice #' . $invoiceId . ' could not be recorded in WHMCS and will be tried again. ' . $error, $invoice['userid']);

            return self::result('error', 'WHMCS did not record the payment.');
        }

        $note = self::confirmedNote($report, $txHash);
        $this->platform->logGateway(self::logData($row, $report, $source) + array('result' => $note), 'Success');
        $this->platform->logActivity($note . ' (invoice #' . $invoiceId . ', recorded ' . Money::format($row['invoice_amount']) . ' ' . $row['invoice_currency'] . ')', $invoice['userid']);
        if (strtoupper((string) $row['invoice_currency']) === (isset($invoice['currency']['code']) ? $invoice['currency']['code'] : '')
            && !Money::matches($invoice['balance'], $row['invoice_amount'])) {
            $this->platform->logActivity('Payvify: the balance of invoice #' . $invoiceId . ' changed after the crypto payment started (it was ' . Money::format($invoice['balance']) . ' ' . $row['invoice_currency'] . ' when the payment arrived, the customer paid for ' . Money::format($row['invoice_amount']) . '). Check the invoice.', $invoice['userid']);
        }

        return self::result('applied', $note);
    }

    /**
     * @param array $row
     * @param array $report
     * @param string $source
     * @param int $now
     *
     * @return array
     */
    private function applyExpired(array $row, array $report, $source, $now)
    {
        if ($row['status'] === 'pending' || $row['status'] === 'confirming') {
            if (Store::transition($row['id'], array('pending', 'confirming'), array('status' => 'expired'), $now)) {
                $invoiceId = (int) $row['whmcs_invoice_id'];
                $message = self::NOTE_EXPIRED . ' (invoice #' . $invoiceId . ', Payvify ' . $row['payvify_invoice_id'] . '). The invoice stays unpaid; the client can pay again.';
                $this->platform->logGateway(self::logData($row, $report, $source) + array('result' => self::NOTE_EXPIRED), 'Expired');
                $this->platform->logActivity($message);
            }
        } elseif ($row['status'] === 'superseded') {
            Store::transition($row['id'], array('superseded'), array('status' => 'expired'), $now);
        }

        return self::result('expired', '');
    }

    /**
     * Leaves the invoice as it is and asks the admin to look at the payment.
     *
     * @param array $row
     * @param array $report
     * @param string $source
     * @param int $now
     * @param string $reason
     * @param int $userId
     *
     * @return array
     */
    private function flagReview(array $row, array $report, $source, $now, $reason, $userId)
    {
        $invoiceId = (int) $row['whmcs_invoice_id'];
        $txHash = isset($report['tx_hash']) && Security::isValidTxHash($report['tx_hash']) ? $report['tx_hash'] : null;
        $changes = array('status' => 'review', 'note' => Settings::truncate($reason, 500)) + self::coinFields($report);
        if ($txHash !== null) {
            $changes['tx_hash'] = $txHash;
        }
        if (Store::transition($row['id'], Store::CLAIMABLE, $changes, $now)) {
            $this->platform->logGateway(self::logData($row, $report, $source) + array('result' => $reason), 'Review needed');
            $this->platform->logActivity('Payvify payment on invoice #' . $invoiceId . ' needs a manual review: ' . $reason
                . ($txHash !== null ? ' Transaction: ' . $txHash : ''), (int) $userId);
        }

        return self::result('review', $reason);
    }

    /**
     * "Payvify payment confirmed: 10.00 USDC on Base. Transaction: 0x..."
     *
     * @param array $report
     * @param string $txHash
     *
     * @return string
     */
    public static function confirmedNote(array $report, $txHash)
    {
        $payAmount = isset($report['pay_amount']) && is_scalar($report['pay_amount']) ? Settings::cleanText($report['pay_amount'], 40) : '';
        $coin = isset($report['currency']) && is_string($report['currency']) ? Settings::cleanText($report['currency'], 16) : '';
        $network = Rails::networkName(isset($report['network']) ? $report['network'] : '');
        $amountText = trim($payAmount . ' ' . $coin);

        return 'Payvify payment confirmed: ' . ($amountText === '' ? 'crypto' : $amountText) . ' on ' . $network . '. Transaction: ' . $txHash;
    }

    /**
     * @param array $report
     *
     * @return array the coin columns of a Store row, from a report
     */
    private static function coinFields(array $report)
    {
        $out = array();
        if (isset($report['network']) && is_string($report['network']) && preg_match('/^[a-z0-9_]{2,32}$/D', $report['network'])) {
            $out['network'] = $report['network'];
        }
        if (isset($report['currency']) && is_string($report['currency']) && preg_match('/^[A-Z0-9]{2,16}$/D', $report['currency'])) {
            $out['coin'] = $report['currency'];
        }
        if (isset($report['pay_amount']) && is_scalar($report['pay_amount']) && preg_match('/^[0-9]+(\.[0-9]+)?$/D', (string) $report['pay_amount'])) {
            $out['pay_amount'] = substr((string) $report['pay_amount'], 0, 64);
        }

        return $out;
    }

    /**
     * What goes to the Gateway Log: identifiers and amounts only.
     *
     * @param array $row
     * @param array $report
     * @param string $source
     *
     * @return array
     */
    private static function logData(array $row, array $report, $source)
    {
        $pick = function ($key, $max) use ($report) {
            return isset($report[$key]) && is_scalar($report[$key]) ? Settings::cleanText($report[$key], $max) : '';
        };

        return array(
            'source' => (string) $source,
            'invoice' => (int) $row['whmcs_invoice_id'],
            'payvify_invoice_id' => (string) $row['payvify_invoice_id'],
            'status' => $pick('status', 20),
            'asked_for' => Money::format($row['amount']) . ' ' . $row['amount_currency'],
            'requested_amount' => $pick('requested_amount', 30),
            'amount_currency' => $pick('amount_currency', 5),
            'base_amount_usd' => $pick('base_amount', 30),
            'pay_amount' => $pick('pay_amount', 40),
            'coin' => $pick('currency', 16),
            'network' => $pick('network', 32),
            'tx_hash' => $pick('tx_hash', 128),
            'invoice_amount' => Money::format($row['invoice_amount']) . ' ' . $row['invoice_currency'],
        );
    }

    /**
     * @param string $result
     * @param string $message
     *
     * @return array
     */
    private static function result($result, $message)
    {
        return array('result' => $result, 'status' => null, 'message' => (string) $message);
    }

    /**
     * @param bool $ok
     * @param string $redirect
     * @param string $message
     * @param bool $created
     *
     * @return array
     */
    private static function outcome($ok, $redirect, $message, $created = false)
    {
        return array('ok' => (bool) $ok, 'redirect' => (string) $redirect, 'message' => (string) $message, 'created' => (bool) $created);
    }
}
