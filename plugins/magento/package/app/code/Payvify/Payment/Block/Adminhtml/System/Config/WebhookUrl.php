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

namespace Payvify\Payment\Block\Adminhtml\System\Config;

use Magento\Backend\Block\Template\Context;
use Magento\Config\Block\System\Config\Form\Field;
use Magento\Framework\Data\Form\Element\AbstractElement;
use Payvify\Payment\Model\Config;

/**
 * Read-only line with the webhook address the module sends as callback_url
 * with every invoice. Nothing has to be pasted anywhere; it is shown so the
 * merchant can allow it in a firewall or a Cloudflare rule.
 */
class WebhookUrl extends Field
{
    /** @var Config */
    private $payvifyConfig;

    /**
     * @param array<string, mixed> $data
     */
    public function __construct(Context $context, Config $payvifyConfig, array $data = [])
    {
        $this->payvifyConfig = $payvifyConfig;
        parent::__construct($context, $data);
    }

    /**
     * No "Use default" checkbox or scope label: the line only shows a value.
     */
    public function render(AbstractElement $element)
    {
        $element->unsScope();
        $element->unsCanUseWebsiteValue();
        $element->unsCanUseDefaultValue();

        return parent::render($element);
    }

    protected function _getElementHtml(AbstractElement $element)
    {
        $url = '';
        try {
            $url = $this->payvifyConfig->getWebhookUrl($this->scopeStoreId());
        } catch (\Throwable $e) {
            $url = '';
        }
        if ($url === '') {
            return '<p>' . $this->escapeHtml(__('Save a store view first; the address is built from its secure base URL.')) . '</p>';
        }
        $html = '<code id="' . $this->escapeHtmlAttr($element->getHtmlId()) . '" style="display:inline-block;word-break:break-all;padding:6px 8px;background:#f8f8f8;border:1px solid #e3e3e3;">'
            . $this->escapeHtml($url) . '</code>';
        if (strpos($url, 'https://') !== 0) {
            $html .= '<p class="note"><span>' . $this->escapeHtml(__(
                'This address is not https. Payvify needs an https address it can reach from the internet: set Base URLs (Secure) under Stores > Configuration > General > Web.'
            )) . '</span></p>';
        }

        return $html;
    }

    /**
     * The store view whose address applies to the scope being edited.
     */
    private function scopeStoreId(): int
    {
        $request = $this->getRequest();
        $storeId = (int) $request->getParam('store');
        if ($storeId > 0) {
            return $storeId;
        }
        $websiteId = (int) $request->getParam('website');
        if ($websiteId > 0) {
            $website = $this->_storeManager->getWebsite($websiteId);
            $defaultStore = method_exists($website, 'getDefaultStore') ? $website->getDefaultStore() : null;
            if ($defaultStore && $defaultStore->getId()) {
                return (int) $defaultStore->getId();
            }
        }
        $default = $this->_storeManager->getDefaultStoreView();

        return $default ? (int) $default->getId() : 1;
    }
}
