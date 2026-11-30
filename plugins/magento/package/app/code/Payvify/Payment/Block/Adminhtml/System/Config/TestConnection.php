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

use Magento\Config\Block\System\Config\Form\Field;
use Magento\Framework\Data\Form\Element\AbstractElement;

/**
 * The "Test connection" button. Its script (view/adminhtml/web/js/test-connection.js)
 * posts the key typed in the form, or the saved one, to the admin controller
 * payvify/system/testConnection and shows the answer next to the button.
 */
class TestConnection extends Field
{
    public function render(AbstractElement $element)
    {
        $element->unsScope();
        $element->unsCanUseWebsiteValue();
        $element->unsCanUseDefaultValue();

        return parent::render($element);
    }

    protected function _getElementHtml(AbstractElement $element)
    {
        $request = $this->getRequest();
        $params = [];
        $website = (int) $request->getParam('website');
        $store = (int) $request->getParam('store');
        if ($store > 0) {
            $params['store'] = $store;
        } elseif ($website > 0) {
            $params['website'] = $website;
        }
        $buttonId = (string) $element->getHtmlId();
        $resultId = $buttonId . '_result';
        $init = [
            'Payvify_Payment/js/test-connection' => [
                'url' => $this->getUrl('payvify/system/testConnection', $params),
                'resultId' => $resultId,
                'keyField' => 'groups[payvify][fields][api_key][value]',
                'baseField' => 'groups[payvify][fields][api_base][value]',
                'testingText' => (string) __('Testing the connection...'),
                'errorText' => (string) __('Payvify could not be reached. Check the Payvify URL and that this server can make outgoing https requests.'),
            ],
        ];
        $json = (string) json_encode($init, JSON_UNESCAPED_SLASHES | JSON_HEX_TAG | JSON_HEX_AMP);

        return '<button type="button" class="action-default scalable" id="' . $this->escapeHtmlAttr($buttonId) . '"'
            . ' data-mage-init="' . $this->escapeHtmlAttr($json) . '">'
            . '<span>' . $this->escapeHtml(__('Test connection')) . '</span></button>'
            . '<p id="' . $this->escapeHtmlAttr($resultId) . '" class="note" role="status" aria-live="polite" style="margin-top:8px;"></p>'
            . '<p class="note"><span>' . $this->escapeHtml(__(
                'Uses the key typed above, or the saved key when the field is unchanged. 400 from Payvify means the key works; nothing is created.'
            )) . '</span></p>';
    }
}
