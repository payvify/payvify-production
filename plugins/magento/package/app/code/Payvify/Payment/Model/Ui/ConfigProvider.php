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

namespace Payvify\Payment\Model\Ui;

use Magento\Checkout\Model\ConfigProviderInterface;
use Magento\Store\Model\StoreManagerInterface;
use Payvify\Payment\Model\Config;

/**
 * What the checkout page needs (window.checkoutConfig.payment.payvify): the
 * description shown under the title, and where to send the customer once the
 * order is placed. The title comes from the payment method itself.
 */
class ConfigProvider implements ConfigProviderInterface
{
    public const CODE = Config::METHOD_CODE;

    /** @var Config */
    private $config;

    /** @var StoreManagerInterface */
    private $storeManager;

    public function __construct(Config $config, StoreManagerInterface $storeManager)
    {
        $this->config = $config;
        $this->storeManager = $storeManager;
    }

    /**
     * @return array<string, mixed>
     */
    public function getConfig()
    {
        try {
            $storeId = (int) $this->storeManager->getStore()->getId();
            $redirectUrl = $this->config->getRedirectUrl($storeId);
        } catch (\Throwable $e) {
            return [];
        }

        return [
            'payment' => [
                self::CODE => [
                    'description' => $this->config->getDescription($storeId),
                    'redirectUrl' => $redirectUrl,
                ],
            ],
        ];
    }
}
