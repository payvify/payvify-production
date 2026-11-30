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

namespace Payvify\Payment\Controller\Webhook;

use Magento\Framework\App\Action\HttpPostActionInterface;
use Magento\Framework\App\CsrfAwareActionInterface;
use Magento\Framework\App\Request\Http as HttpRequest;
use Magento\Framework\App\Request\InvalidRequestException;
use Magento\Framework\App\RequestInterface;
use Magento\Framework\Controller\Result\Json;
use Magento\Framework\Controller\Result\JsonFactory;
use Payvify\Payment\Model\Logger;
use Payvify\Payment\Model\WebhookProcessor;

/**
 * POST /payvify/webhook: payment notifications from Payvify.
 *
 * Magento's form key check does not apply (Payvify cannot know it); the
 * HMAC-SHA256 signature of the raw body authenticates the request instead, and
 * it is checked before anything else. The answer is JSON, always within a few
 * seconds, and never a redirect: 2xx tells Payvify the notification arrived.
 */
class Index implements HttpPostActionInterface, CsrfAwareActionInterface
{
    /** Payvify bodies are under a few kilobytes. */
    private const MAX_BODY_BYTES = 65536;

    /** @var HttpRequest */
    private $request;

    /** @var JsonFactory */
    private $jsonFactory;

    /** @var WebhookProcessor */
    private $processor;

    /** @var Logger */
    private $logger;

    public function __construct(HttpRequest $request, JsonFactory $jsonFactory, WebhookProcessor $processor, Logger $logger)
    {
        $this->request = $request;
        $this->jsonFactory = $jsonFactory;
        $this->processor = $processor;
        $this->logger = $logger;
    }

    /**
     * @return Json
     */
    public function execute()
    {
        $raw = (string) $this->request->getContent();
        if (strlen($raw) > self::MAX_BODY_BYTES) {
            return $this->respond(413, ['error' => 'Payload too large.']);
        }
        $signature = $this->request->getHeader('X-Payvify-Signature');
        try {
            [$status, $body] = $this->processor->handle($raw, is_string($signature) ? $signature : null);
        } catch (\Throwable $e) {
            // Not 2xx: Payvify delivers the notification again later.
            $this->logger->error('Webhook could not be processed: ' . $e->getMessage());
            [$status, $body] = [500, ['error' => 'The order could not be updated. It will be tried again.']];
        }

        return $this->respond($status, $body);
    }

    public function createCsrfValidationException(RequestInterface $request): ?InvalidRequestException
    {
        return null;
    }

    public function validateForCsrf(RequestInterface $request): ?bool
    {
        return true;
    }

    /**
     * @param array<string, mixed> $body
     */
    private function respond(int $status, array $body): Json
    {
        $result = $this->jsonFactory->create();
        $result->setHttpResponseCode($status);
        $result->setHeader('Cache-Control', 'no-store', true);
        $result->setData($body);

        return $result;
    }
}
