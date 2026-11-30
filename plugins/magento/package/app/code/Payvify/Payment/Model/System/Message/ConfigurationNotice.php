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

namespace Payvify\Payment\Model\System\Message;

use Magento\Framework\Notification\MessageInterface;
use Magento\Store\Model\StoreManagerInterface;
use Payvify\Payment\Model\AmountResolver;
use Payvify\Payment\Model\Config;

/**
 * Admin notice (top of every admin page) when Payvify is enabled for a store
 * view but hidden at checkout there: the API key, webhook secret or Payvify URL
 * is missing, or the base currency is not USD or EUR and Magento has no
 * exchange rate from it to USD or EUR.
 */
class ConfigurationNotice implements MessageInterface
{
    /** @var Config */
    private $config;

    /** @var AmountResolver */
    private $amounts;

    /** @var StoreManagerInterface */
    private $storeManager;

    /** @var string[]|null */
    private $problems;

    public function __construct(Config $config, AmountResolver $amounts, StoreManagerInterface $storeManager)
    {
        $this->config = $config;
        $this->amounts = $amounts;
        $this->storeManager = $storeManager;
    }

    public function getIdentity()
    {
        return 'payvify_payment_configuration_' . hash('sha256', implode('|', $this->problems()));
    }

    public function isDisplayed()
    {
        return $this->problems() !== [];
    }

    public function getText()
    {
        return (string) __('Payvify is hidden at checkout: %1', implode(' ', $this->problems()));
    }

    public function getSeverity()
    {
        return self::SEVERITY_MAJOR;
    }

    /**
     * @return string[]
     */
    private function problems(): array
    {
        if ($this->problems !== null) {
            return $this->problems;
        }
        $problems = [];
        try {
            foreach ($this->storeManager->getStores() as $store) {
                $storeId = (int) $store->getId();
                if (!$this->config->isActive($storeId)) {
                    continue;
                }
                $name = (string) $store->getName();
                if (!$this->config->isReady($storeId)) {
                    $problems[] = (string) __(
                        'In "%1" the API key, the webhook secret or the Payvify URL is missing or not valid (Stores > Configuration > Sales > Payment Methods > Payvify).',
                        $name
                    );
                    continue;
                }
                $base = method_exists($store, 'getBaseCurrencyCode') ? (string) $store->getBaseCurrencyCode() : '';
                if ($base !== '' && !$this->amounts->canHandleBaseCurrency($base)) {
                    $problems[] = (string) __(
                        'In "%1" the base currency is %2: Payvify takes USD or EUR, so add a %2 to USD rate under Stores > Currency Rates (USD must be an allowed currency).',
                        $name,
                        $base
                    );
                }
            }
        } catch (\Throwable $e) {
            $problems = [];
        }
        $this->problems = array_slice(array_values(array_unique($problems)), 0, 5);

        return $this->problems;
    }
}
