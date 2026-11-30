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

use Magento\Config\Model\Config\Backend\Encrypted;
use Magento\Framework\Exception\LocalizedException;
use Payvify\Payment\Model\SettingsValidator;

/**
 * The API key: checked against the pvf_live_ format, then stored encrypted.
 * An unchanged field (shown as asterisks) keeps the saved key.
 */
class ApiKey extends Encrypted
{
    /**
     * @return void
     * @throws LocalizedException when the key is not in the pvf_live_ format
     */
    public function beforeSave()
    {
        $settings = new SettingsValidator();
        $value = trim((string) $this->getValue());
        if ($value !== '' && !$settings->isObscured($value)) {
            if (!$settings->isValidApiKey($value)) {
                throw new LocalizedException(__(
                    'The Payvify API key must be pvf_live_ followed by 48 characters (0-9 and a-f). Copy it again from Dashboard > Developers on payvify.io.'
                ));
            }
            $this->setValue($value);
        }
        parent::beforeSave();
    }
}
