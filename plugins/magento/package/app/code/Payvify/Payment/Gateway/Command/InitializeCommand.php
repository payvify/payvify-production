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

namespace Payvify\Payment\Gateway\Command;

use Magento\Framework\DataObject;
use Magento\Payment\Gateway\CommandInterface;
use Magento\Payment\Gateway\ConfigInterface;
use Magento\Payment\Gateway\Data\PaymentDataObjectInterface;
use Magento\Sales\Model\Order;
use Magento\Sales\Model\Order\Payment;

/**
 * Runs when the order is placed (payment action "initialize"): the order is
 * created in the "Pending Payment" state, without contacting Payvify yet. The
 * customer is then sent to /payvify/redirect, which creates the Payvify invoice.
 * The order confirmation email is held back until the payment is confirmed.
 */
class InitializeCommand implements CommandInterface
{
    /** @var ConfigInterface */
    private $config;

    public function __construct(ConfigInterface $config)
    {
        $this->config = $config;
    }

    /**
     * @param array<string, mixed> $commandSubject
     * @return null
     */
    public function execute(array $commandSubject)
    {
        $stateObject = $commandSubject['stateObject'] ?? null;
        if (!$stateObject instanceof DataObject) {
            throw new \InvalidArgumentException('The state object is missing.');
        }

        $storeId = null;
        $paymentDataObject = $commandSubject['payment'] ?? null;
        if ($paymentDataObject instanceof PaymentDataObjectInterface) {
            $storeId = (int) $paymentDataObject->getOrder()->getStoreId();
            $payment = $paymentDataObject->getPayment();
            if ($payment instanceof Payment) {
                $order = $payment->getOrder();
                if ($order instanceof Order) {
                    $order->setCanSendNewEmailFlag(false);
                }
            }
        }

        $status = $this->config->getValue('order_status', $storeId);
        $stateObject->setData('state', Order::STATE_PENDING_PAYMENT);
        $stateObject->setData('status', is_string($status) && $status !== '' ? $status : Order::STATE_PENDING_PAYMENT);
        $stateObject->setData('is_notified', false);

        return null;
    }
}
