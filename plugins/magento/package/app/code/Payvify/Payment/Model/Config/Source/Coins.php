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

namespace Payvify\Payment\Model\Config\Source;

use Magento\Framework\Data\OptionSourceInterface;
use Payvify\Payment\Model\Rails;

/**
 * Choices of the "Coins offered" setting.
 */
class Coins implements OptionSourceInterface
{
    /** @var Rails */
    private $rails;

    public function __construct(Rails $rails)
    {
        $this->rails = $rails;
    }

    /**
     * @return array<int, array{value: string, label: \Magento\Framework\Phrase}>
     */
    public function toOptionArray()
    {
        $options = [];
        foreach ($this->rails->labels() as $value => $label) {
            $options[] = ['value' => (string) $value, 'label' => __($label)];
        }

        return $options;
    }
}
