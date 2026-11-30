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

namespace Payvify\Payment\Model;

use Magento\Framework\App\Config\ScopeConfigInterface;
use Magento\Store\Model\ScopeInterface;
use Psr\Log\LoggerInterface;

/**
 * Writes to var/log/payvify.log (see etc/di.xml).
 *
 * Warnings and errors are always written, so the merchant can see why a payment
 * could not start or a notification was refused. Debug lines are written only
 * when "Debug log" is on. API keys, webhook secrets and signatures are never
 * written: values that look like them are replaced before anything is logged.
 */
class Logger
{
    private const SECRET_PATTERN = '/pvf_live_[A-Za-z0-9]+|whsec_[A-Za-z0-9]+|sha256=[a-f0-9]{16,}/';

    private const SENSITIVE_KEY = '/key|secret|signature|token|password|authorization/i';

    /** @var LoggerInterface */
    private $logger;

    /** @var ScopeConfigInterface */
    private $scopeConfig;

    public function __construct(LoggerInterface $logger, ScopeConfigInterface $scopeConfig)
    {
        $this->logger = $logger;
        $this->scopeConfig = $scopeConfig;
    }

    /**
     * @param array<string, mixed> $context
     */
    public function debug(string $message, array $context = [], ?int $storeId = null): void
    {
        if (!$this->scopeConfig->isSetFlag(Config::XML_PATH_PREFIX . 'debug', ScopeInterface::SCOPE_STORE, $storeId)) {
            return;
        }
        $this->logger->debug($this->mask($message), $this->clean($context));
    }

    /**
     * @param array<string, mixed> $context
     */
    public function warning(string $message, array $context = []): void
    {
        $this->logger->warning($this->mask($message), $this->clean($context));
    }

    /**
     * @param array<string, mixed> $context
     */
    public function error(string $message, array $context = []): void
    {
        $this->logger->error($this->mask($message), $this->clean($context));
    }

    private function mask(string $text): string
    {
        $text = (string) preg_replace(self::SECRET_PATTERN, '[hidden]', $text);

        return strlen($text) > 4000 ? substr($text, 0, 4000) . '...' : $text;
    }

    /**
     * @param array<mixed> $context
     * @return array<mixed>
     */
    private function clean(array $context, int $depth = 0): array
    {
        $out = [];
        foreach ($context as $key => $value) {
            if (is_string($key) && preg_match(self::SENSITIVE_KEY, $key) === 1) {
                $out[$key] = '[hidden]';
            } elseif (is_array($value)) {
                $out[$key] = $depth < 3 ? $this->clean($value, $depth + 1) : '[...]';
            } elseif (is_string($value)) {
                $out[$key] = $this->mask($value);
            } elseif (is_scalar($value) || $value === null) {
                $out[$key] = $value;
            } else {
                $out[$key] = is_object($value) ? get_class($value) : gettype($value);
            }
        }

        return $out;
    }
}
