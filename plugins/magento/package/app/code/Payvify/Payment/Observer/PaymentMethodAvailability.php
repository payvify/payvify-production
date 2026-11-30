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

namespace Payvify\Payment\Observer;

use Magento\Framework\DataObject;
use Magento\Framework\Event\Observer;
use Magento\Framework\Event\ObserverInterface;
use Payvify\Payment\Model\AmountResolver;
use Payvify\Payment\Model\Config;

/**
 * Event payment_method_is_active: hides Payvify at checkout when it could not
 * take the payment, instead of failing after the order is placed:
 *  - the API key, the webhook secret or the Payvify URL is missing or invalid;
 *  - the cart total cannot be expressed in USD or EUR (no exchange rate in
 *    Magento from the base currency) or is below 0.10.
 * The admin sees a notice explaining why (Model/System/Message/ConfigurationNotice).
 */
class PaymentMethodAvailability implements ObserverInterface
{
    /** @var Config */
    private $config;

    /** @var AmountResolver */
    private $amounts;

    public function __construct(Config $config, AmountResolver $amounts)
    {
        $this->config = $config;
        $this->amounts = $amounts;
    }

    public function execute(Observer $observer)
    {
        $event = $observer->getEvent();
        $method = $event->getData('method_instance');
        if (!is_object($method) || !method_exists($method, 'getCode') || $method->getCode() !== Config::METHOD_CODE) {
            return;
        }
        $result = $event->getData('result');
        if (!$result instanceof DataObject || !$result->getData('is_available')) {
            return;
        }
        $quote = $event->getData('quote');
        $storeId = null;
        if ($quote instanceof DataObject && $quote->getData('store_id') !== null) {
            $storeId = (int) $quote->getData('store_id');
        }
        if (!$this->config->isReady($storeId)) {
            $result->setData('is_available', false);

            return;
        }
        if ($quote instanceof DataObject && $this->amounts->forQuote($quote) === null) {
            $result->setData('is_available', false);
        }
    }
}
