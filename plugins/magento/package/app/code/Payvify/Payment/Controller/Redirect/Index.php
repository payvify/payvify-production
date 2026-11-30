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

namespace Payvify\Payment\Controller\Redirect;

use Magento\Checkout\Model\Session as CheckoutSession;
use Magento\Framework\App\Action\HttpGetActionInterface;
use Magento\Framework\App\RequestInterface;
use Magento\Framework\Controller\Result\Redirect;
use Magento\Framework\Controller\Result\RedirectFactory;
use Magento\Framework\Message\ManagerInterface;
use Magento\Sales\Api\OrderManagementInterface;
use Magento\Sales\Model\Order;
use Magento\Sales\Model\ResourceModel\Order as OrderResource;
use Payvify\Payment\Model\Api\Client;
use Payvify\Payment\Model\Config;
use Payvify\Payment\Model\InvoiceCreator;
use Payvify\Payment\Model\Logger;
use Payvify\Payment\Model\OrderFinder;
use Payvify\Payment\Model\OrderLock;
use Payvify\Payment\Model\OrderToken;
use Payvify\Payment\Model\PaymentUpdater;
use Payvify\Payment\Model\WebhookValidator;

/**
 * GET /payvify/redirect: where the checkout sends the customer right after the
 * order is placed (the order is in Pending Payment). It creates the Payvify
 * invoice for that order, or reuses the open one, and redirects to the Payvify
 * payment page.
 *
 * With ?order=<number>&token=<token> (the "pay again" link) it works for that
 * order from any browser. If the very first invoice cannot be created (and no
 * other request stored one meanwhile), the order is canceled and the cart
 * restored, so the customer can try again or choose another payment method.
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

    /** @var InvoiceCreator */
    private $invoiceCreator;

    /** @var PaymentUpdater */
    private $updater;

    /** @var OrderFinder */
    private $finder;

    /** @var OrderLock */
    private $orderLock;

    /** @var OrderToken */
    private $tokens;

    /** @var OrderManagementInterface */
    private $orderManagement;

    /** @var OrderResource */
    private $orderResource;

    /** @var Config */
    private $config;

    /** @var Logger */
    private $logger;

    public function __construct(
        RequestInterface $request,
        RedirectFactory $redirectFactory,
        CheckoutSession $checkoutSession,
        ManagerInterface $messageManager,
        InvoiceCreator $invoiceCreator,
        PaymentUpdater $updater,
        OrderFinder $finder,
        OrderLock $orderLock,
        OrderToken $tokens,
        OrderManagementInterface $orderManagement,
        OrderResource $orderResource,
        Config $config,
        Logger $logger
    ) {
        $this->config = $config;
        $this->request = $request;
        $this->redirectFactory = $redirectFactory;
        $this->checkoutSession = $checkoutSession;
        $this->messageManager = $messageManager;
        $this->invoiceCreator = $invoiceCreator;
        $this->updater = $updater;
        $this->finder = $finder;
        $this->orderLock = $orderLock;
        $this->tokens = $tokens;
        $this->orderManagement = $orderManagement;
        $this->orderResource = $orderResource;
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
            $this->messageManager->addErrorMessage((string) __('We could not find your order. If you already paid, it will be updated automatically.'));

            return $redirect->setPath('checkout/cart');
        }

        if ($this->updater->orderCondition($order) === WebhookValidator::ORDER_AWAITING && $this->invoiceCreator->needsStatusCheck($order)) {
            // The latest invoice expired or is about to, so a new one would be made. Ask
            // Payvify first: a payment sent at the last moment may be confirming or paid.
            try {
                $this->updater->checkOrder((int) $order->getEntityId(), 'redirect', Client::STATUS_TIMEOUT, 1);
                $order = $this->orderLock->load((int) $order->getEntityId());
            } catch (\Throwable $e) {
                $this->logger->warning('Status check before a new invoice failed for order #' . $order->getIncrementId() . ': ' . $e->getMessage());
            }
        }

        $condition = $this->updater->orderCondition($order);
        if ($condition === WebhookValidator::ORDER_PAID) {
            if ($fromSession) {
                return $redirect->setPath('checkout/onepage/success');
            }
            $this->messageManager->addSuccessMessage((string) __('Order #%1 is already paid. Thank you.', $order->getIncrementId()));

            return $redirect->setUrl($this->config->getStoreBaseUrl((int) $order->getStoreId()));
        }
        if ($condition !== WebhookValidator::ORDER_AWAITING) {
            $this->messageManager->addErrorMessage((string) __('Order #%1 can no longer be paid online. Please contact the store.', $order->getIncrementId()));

            return $redirect->setPath('checkout/cart');
        }

        $firstAttempt = $this->invoiceCreator->hasNoInvoice($order);
        try {
            return $redirect->setUrl($this->invoiceCreator->paymentUrlFor($order));
        } catch (\Throwable $e) {
            if (!$e instanceof \Magento\Framework\Exception\LocalizedException) {
                $this->logger->error('Payvify redirect failed for order #' . $order->getIncrementId() . ': ' . $e->getMessage());
            }
        }

        $this->messageManager->addErrorMessage((string) __(InvoiceCreator::CUSTOMER_ERROR));
        if ($fromSession && $firstAttempt && $this->stillHasNoInvoice((int) $order->getEntityId())) {
            $this->cancelAndRestoreCart($order);
        }

        return $redirect->setPath('checkout/cart');
    }

    /**
     * Read again after the failure: another request for the same order (a reload, a
     * second tab) may have stored an invoice the customer was sent to, and then the
     * order must stay open.
     */
    private function stillHasNoInvoice(int $orderId): bool
    {
        try {
            return $this->invoiceCreator->hasNoInvoice($this->orderLock->load($orderId));
        } catch (\Throwable $e) {
            return false;
        }
    }

    /**
     * The order from a signed "pay again" link, or else the one just placed in this session.
     *
     * @return array{0: Order|null, 1: bool} the order, and whether it came from the session
     */
    private function resolveOrder(): array
    {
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
                    $sessionOrderId = (int) $this->checkoutSession->getLastOrderId();

                    return [$order, $sessionOrderId === (int) $order->getEntityId()];
                }
            }

            return [null, false];
        }

        $order = $this->checkoutSession->getLastRealOrder();
        if (!$order instanceof Order || !$order->getEntityId()) {
            return [null, false];
        }
        $payment = $order->getPayment();
        if ($payment === null || $payment->getMethod() !== Config::METHOD_CODE) {
            return [null, false];
        }

        return [$order, true];
    }

    /**
     * The very first invoice could not be created: cancel the order (stock is released) and
     * give the customer their cart back.
     */
    private function cancelAndRestoreCart(Order $order): void
    {
        $orderId = (int) $order->getEntityId();
        try {
            if ($this->orderManagement->cancel($orderId)) {
                $this->orderLock->run($orderId, function (Order $fresh): void {
                    $fresh->addCommentToStatusHistory(
                        'The order was canceled and the customer got the cart back, because the Payvify payment could not start (see the comment above).',
                        false,
                        false
                    );
                    $this->orderResource->save($fresh);
                });
            }
        } catch (\Throwable $e) {
            $this->logger->warning('Order #' . $order->getIncrementId() . ' could not be canceled after the Payvify error: ' . $e->getMessage());
        }
        try {
            $this->checkoutSession->restoreQuote();
        } catch (\Throwable $e) {
            $this->logger->warning('The cart of order #' . $order->getIncrementId() . ' could not be restored: ' . $e->getMessage());
        }
    }
}
