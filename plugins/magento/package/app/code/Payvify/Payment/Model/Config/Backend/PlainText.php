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
use Payvify\Payment\Model\SettingsValidator;

/**
 * The checkout title and description: plain text, trimmed and limited in
 * length. An empty field falls back to the default text.
 */
class PlainText extends Value
{
    /**
     * @return $this
     */
    public function beforeSave()
    {
        $settings = new SettingsValidator();
        $path = (string) $this->getPath();
        $isTitle = $this->getField() === 'title' || substr($path, -6) === '/title';
        $this->setValue($settings->cleanText(
            $this->getValue(),
            $isTitle ? SettingsValidator::TITLE_MAX : SettingsValidator::DESCRIPTION_MAX,
            $isTitle ? SettingsValidator::DEFAULT_TITLE : SettingsValidator::DEFAULT_DESCRIPTION
        ));

        return parent::beforeSave();
    }
}
