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
use Payvify\Payment\Model\SettingsValidator;

/**
 * The Payvify URL: https only (plain http only for a local test host), saved
 * without a trailing slash. An empty field means https://payvify.io.
 */
class ApiBase extends Value
{
    /**
     * @return $this
     * @throws LocalizedException when the address is not acceptable
     */
    public function beforeSave()
    {
        $settings = new SettingsValidator();
        $raw = trim((string) $this->getValue());
        $normalized = $settings->normalizeBaseUrl($raw === '' ? SettingsValidator::DEFAULT_API_BASE : $raw);
        if ($normalized === null) {
            throw new LocalizedException(__(
                'The Payvify URL must be an https address with no path, such as https://payvify.io.'
            ));
        }
        $this->setValue($normalized);

        return parent::beforeSave();
    }
}
