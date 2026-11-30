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

namespace Payvify\Payment\Controller\Return;

use Magento\Checkout\Model\Session as CheckoutSession;
use Magento\Framework\App\Action\HttpGetActionInterface;
use Magento\Framework\App\RequestInterface;
use Magento\Framework\Controller\Result\Redirect;
use Magento\Framework\Controller\Result\RedirectFactory;
use Magento\Framework\Message\ManagerInterface;
use Magento\Sales\Model\Order;
use Payvify\Payment\Model\Config;
use Payvify\Payment\Model\InvoiceRecords;
use Payvify\Payment\Model\Logger;
use Payvify\Payment\Model\OrderFinder;
use Payvify\Payment\Model\OrderLock;
use Payvify\Payment\Model\OrderToken;
use Payvify\Payment\Model\PaymentUpdater;
use Payvify\Payment\Model\WebhookValidator;

/**
 * GET /payvify/return?order=<number>&token=<token>: the success_url of every
 * invoice, behind the "Return to store" link Payvify shows once the invoice is
 * paid. Landing here proves nothing, so the module asks Payvify for the status
 * (same rules as the webhook, useful when a firewall blocks the webhook) and
 * then sends the customer to the right place:
 *  - paid: the order success page;
 *  - payment seen but not final yet: the success page with a note;
 *  - still open: back to the Payvify payment page;
 *  - expired: a new invoice (through /payvify/redirect);
 *  - canceled or on hold: the cart, with a message.
 */
class Index implements HttpGetActionInterface
{
    /** @var RequestInterface */
    private $request;

    /** @var RedirectFactory */
    private $redirectFactory;

    /** @var CheckoutSession */
    private $checkoutSession;

    /** @var ManagerInterface */
    private $messageManager;

    /** @var PaymentUpdater */
    private $updater;

    /** @var OrderFinder */
    private $finder;

    /** @var OrderLock */
    private $orderLock;

    /** @var OrderToken */
    private $tokens;

    /** @var InvoiceRecords */
    private $records;

    /** @var Config */
    private $config;

    /** @var Logger */
    private $logger;

    public function __construct(
        RequestInterface $request,
        RedirectFactory $redirectFactory,
        CheckoutSession $checkoutSession,
        ManagerInterface $messageManager,
        PaymentUpdater $updater,
        OrderFinder $finder,
        OrderLock $orderLock,
        OrderToken $tokens,
        InvoiceRecords $records,
        Config $config,
        Logger $logger
    ) {
        $this->request = $request;
        $this->redirectFactory = $redirectFactory;
        $this->checkoutSession = $checkoutSession;
        $this->messageManager = $messageManager;
        $this->updater = $updater;
        $this->finder = $finder;
        $this->orderLock = $orderLock;
        $this->tokens = $tokens;
        $this->records = $records;
        $this->config = $config;
        $this->logger = $logger;
    }

    /**
     * @return Redirect
     */
    public function execute()
    {
        $redirect = $this->redirectFactory->create();
        [$order, $fromSession] = $this->resolveOrder();
        if ($order === null) {
            $this->messageManager->addNoticeMessage((string) __('We could not find your order from this link. If you paid, the order is updated automatically and you will receive an email.'));

            return $redirect->setPath('checkout/cart');
        }
        $orderId = (int) $order->getEntityId();
        $storeId = (int) $order->getStoreId();

        if ($this->updater->orderCondition($order) === WebhookValidator::ORDER_AWAITING) {
            try {
                $this->updater->checkOrder($orderId, 'return', 8, 2);
                $order = $this->orderLock->load($orderId);
            } catch (\Throwable $e) {
                $this->logger->warning('Status check on return failed for order #' . $order->getIncrementId() . ': ' . $e->getMessage());
            }
        }

        $condition = $this->updater->orderCondition($order);
        if ($condition === WebhookValidator::ORDER_PAID) {
            return $this->toSuccess($redirect, $order, $fromSession, (string) __('Thank you. Your payment for order #%1 was received.', $order->getIncrementId()));
        }
        if ($condition !== WebhookValidator::ORDER_AWAITING) {
            $this->messageManager->addErrorMessage((string) __('Order #%1 can no longer be paid online. Please contact the store.', $order->getIncrementId()));

            return $redirect->setPath('checkout/cart');
        }

        $payment = $order->getPayment();
        $records = $this->records->decode($payment ? $payment->getAdditionalInformation(InvoiceRecords::INFO_KEY) : null);
        $latest = $this->records->latest($records);
        if ($latest !== null && ($latest['status'] ?? '') === InvoiceRecords::STATUS_CONFIRMING) {
            return $this->toSuccess($redirect, $order, $fromSession, (string) __(
                'Your payment for order #%1 was received and is waiting for blockchain confirmations. The order updates automatically and you will receive an email.',
                $order->getIncrementId()
            ), true);
        }
        $open = $this->records->openRecord($records, time());
        if ($open !== null) {
            return $redirect->setUrl((string) $open['payment_url']);
        }

        // The invoice expired: start a new payment for the same order.
        $token = $this->tokens->create($order);
        $query = $token !== '' ? ['order' => (string) $order->getIncrementId(), 'token' => $token] : [];

        return $redirect->setUrl($this->config->getRedirectUrl($storeId, $query));
    }

    /**
     * The success page when this browser placed the order, else the store home page,
     * with a message either way.
     */
    private function toSuccess(Redirect $redirect, Order $order, bool $fromSession, string $message, bool $notice = false): Redirect
    {
        // Magento's success page needs the session that placed the order, and shows only once.
        $successPage = $fromSession && (int) $this->checkoutSession->getLastSuccessQuoteId() > 0;
        if ($notice) {
            $this->messageManager->addNoticeMessage($message);
        } elseif (!$successPage) {
            $this->messageManager->addSuccessMessage($message);
        }

        return $successPage
            ? $redirect->setPath('checkout/onepage/success')
            : $redirect->setUrl($this->config->getStoreBaseUrl((int) $order->getStoreId()));
    }

    /**
     * The order from the signed link, or else the one placed in this session.
     *
     * @return array{0: Order|null, 1: bool} the order, and whether this session placed it
     */
    private function resolveOrder(): array
    {
        $sessionOrderId = (int) $this->checkoutSession->getLastOrderId();
        $number = $this->request->getParam('order');
        $token = $this->request->getParam('token');
        if (is_string($number) && $number !== '' && is_string($token) && $token !== '') {
            foreach ($this->finder->findByIncrementId($number) as $candidate) {
                try {
                    $order = $this->orderLock->load($candidate['entity_id']);
                } catch (\Throwable $e) {
                    continue;
                }
                if ($this->tokens->isValid($order, $token)) {
                    return [$order, $sessionOrderId > 0 && $sessionOrderId === (int) $order->getEntityId()];
                }
            }
        }

        $order = $this->checkoutSession->getLastRealOrder();
        if (!$order instanceof Order || !$order->getEntityId()) {
            return [null, false];
        }
        $payment = $order->getPayment();
        if ($payment === null || $payment->getMethod() !== Config::METHOD_CODE) {
            return [null, false];
        }
        if (is_string($number) && $number !== '' && $number !== (string) $order->getIncrementId()) {
            // A link for another order, without a valid token: do not show this session's order instead.
            return [null, false];
        }

        return [$order, true];
    }
}
