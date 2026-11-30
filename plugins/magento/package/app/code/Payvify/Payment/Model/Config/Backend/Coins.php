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

namespace Payvify\Payment\Model\Config\Backend;

use Magento\Framework\App\Config\Value;
use Magento\Framework\Exception\LocalizedException;
use Payvify\Payment\Model\Rails;

/**
 * "Coins offered": the customer choice or exactly one of the 22 network and coin pairs.
 */
class Coins extends Value
{
    /**
     * @return $this
     * @throws LocalizedException for a value that is not one of the choices
     */
    public function beforeSave()
    {
        $rails = new Rails();
        $value = trim((string) $this->getValue());
        if ($value === '') {
            $value = Rails::CUSTOMER_CHOICE;
        }
        if (!$rails->isValidChoice($value)) {
            throw new LocalizedException(__('Choose the coins to offer from the list.'));
        }
        $this->setValue($value);

        return parent::beforeSave();
    }
}
