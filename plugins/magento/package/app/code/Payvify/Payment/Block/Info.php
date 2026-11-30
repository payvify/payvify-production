<?php
/**
 * Payvify crypto payments for Magento 2.
 *
 * @author    Payvify
 * @copyright Copyright (c) 2026 Payvify
 * @license   MIT License. See LICENSE.txt in this module.
 * @link      https://payvify.io/integrations/magento
 */

declare(strict_types=1);

namespace Payvify\Payment\Block;

use Magento\Framework\DataObject;
use Payvify\Payment\Model\InvoiceRecords;
use Payvify\Payment\Model\Rails;

/**
 * The payment block of an order (admin order page, customer account, emails):
 * the Payvify invoice, its status and, once paid, the coin, network and
 * transaction. Magento's default info template escapes every value.
 */
class Info extends \Magento\Payment\Block\Info
{
    private const STATUS_LABELS = [
        InvoiceRecords::STATUS_PENDING => 'Waiting for payment',
        InvoiceRecords::STATUS_CONFIRMING => 'Payment seen, waiting for confirmations',
        InvoiceRecords::STATUS_PAID => 'Paid',
        InvoiceRecords::STATUS_EXPIRED => 'Expired without payment',
        InvoiceRecords::STATUS_REVIEW => 'Needs review (see the order comments)',
    ];

    /**
     * @param DataObject|array<string, mixed>|null $transport
     * @return DataObject
     */
    protected function _prepareSpecificInformation($transport = null)
    {
        if ($this->_paymentSpecificInformation !== null) {
            return $this->_paymentSpecificInformation;
        }
        $transport = parent::_prepareSpecificInformation($transport);
        $info = $this->getInfo();
        $records = new InvoiceRecords();
        $latest = $records->latest($records->decode($info->getAdditionalInformation(InvoiceRecords::INFO_KEY)));
        if ($latest === null) {
            return $transport;
        }

        $rows = [];
        $status = (string) ($info->getAdditionalInformation('payvify_status') ?: ($latest['status'] ?? ''));
        if (isset(self::STATUS_LABELS[$status])) {
            $rows[(string) __('Payvify status')] = (string) __(self::STATUS_LABELS[$status]);
        }
        $payAmount = (string) ($info->getAdditionalInformation('payvify_pay_amount') ?: ($latest['pay_amount'] ?? ''));
        $currency = (string) ($info->getAdditionalInformation('payvify_currency') ?: ($latest['currency'] ?? ''));
        $network = (string) ($info->getAdditionalInformation('payvify_network') ?: ($latest['network'] ?? ''));
        if ($payAmount !== '' && $currency !== '') {
            $paid = $payAmount . ' ' . $currency;
            if ($network !== '') {
                $paid .= ' ' . (string) __('on %1', (new Rails())->networkName($network));
            }
            $rows[(string) __('Paid with')] = $paid;
        }
        $txHash = (string) ($info->getAdditionalInformation('payvify_tx_hash') ?: ($latest['tx_hash'] ?? ''));
        if ($txHash !== '') {
            $rows[(string) __('Transaction')] = $txHash;
        }
        if (!$this->getIsSecureMode()) {
            // Admin only: what the invoice was made for.
            $invoiceId = (string) ($info->getAdditionalInformation('payvify_invoice_id') ?: ($latest['id'] ?? ''));
            if ($invoiceId !== '') {
                $rows[(string) __('Payvify invoice')] = $invoiceId;
            }
            if (isset($latest['amount'], $latest['amount_currency'])) {
                $rows[(string) __('Invoice amount')] = (string) $latest['amount'] . ' ' . (string) $latest['amount_currency'];
            }
        }

        return $transport->addData($rows);
    }
}
