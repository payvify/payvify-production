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

use Magento\Framework\App\DeploymentConfig;
use Magento\Sales\Model\Order;

/**
 * The token in the links Payvify sends the customer back with (success_url) and
 * in the "pay again" link: an HMAC-SHA256 of the order id and number, keyed with
 * this installation's encryption key (app/etc/env.php crypt/key). It proves the
 * visitor got the link from this store, so a return from another browser or
 * device still finds the order, and nobody can look up someone else's order.
 */
class OrderToken
{
    private const LABEL = 'payvify-order-link';

    /** @var DeploymentConfig */
    private $deploymentConfig;

    public function __construct(DeploymentConfig $deploymentConfig)
    {
        $this->deploymentConfig = $deploymentConfig;
    }

    /**
     * '' when the installation has no encryption key (the links then rely on the session).
     */
    public function create(Order $order): string
    {
        $key = $this->key();
        if ($key === '') {
            return '';
        }

        return hash_hmac('sha256', self::LABEL . '|' . (int) $order->getEntityId() . '|' . (string) $order->getIncrementId(), $key);
    }

    /**
     * @param mixed $token
     */
    public function isValid(Order $order, $token): bool
    {
        if (!is_string($token) || preg_match('/^[a-f0-9]{64}$/', $token) !== 1) {
            return false;
        }
        $expected = $this->create($order);

        return $expected !== '' && hash_equals($expected, $token);
    }

    private function key(): string
    {
        try {
            $value = $this->deploymentConfig->get('crypt/key');
        } catch (\Throwable $e) {
            return '';
        }

        return is_string($value) ? trim($value) : '';
    }
}
