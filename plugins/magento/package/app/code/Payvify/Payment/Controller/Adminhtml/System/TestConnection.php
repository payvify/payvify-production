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

namespace Payvify\Payment\Controller\Adminhtml\System;

use Magento\Backend\App\Action;
use Magento\Backend\App\Action\Context;
use Magento\Framework\App\Action\HttpPostActionInterface;
use Magento\Framework\App\Config\ScopeConfigInterface;
use Magento\Framework\Controller\Result\Json;
use Magento\Framework\Controller\Result\JsonFactory;
use Magento\Store\Model\ScopeInterface;
use Payvify\Payment\Model\Api\Client;
use Payvify\Payment\Model\Config;
use Payvify\Payment\Model\Logger;
use Payvify\Payment\Model\SettingsValidator;

/**
 * Admin "Test connection": sends an empty invoice request with the API key and
 * reads the answer. Nothing is created: 400 (the empty body is refused) means
 * the key works, 401 that it is not valid, 403 that the account is suspended.
 * Only admins with the Payvify settings permission can call it (POST with the
 * admin form key).
 */
class TestConnection extends Action implements HttpPostActionInterface
{
    public const ADMIN_RESOURCE = 'Payvify_Payment::config';

    /** @var JsonFactory */
    private $jsonFactory;

    /** @var Config */
    private $config;

    /** @var SettingsValidator */
    private $settings;

    /** @var Client */
    private $client;

    /** @var Logger */
    private $logger;

    public function __construct(
        Context $context,
        JsonFactory $jsonFactory,
        Config $config,
        SettingsValidator $settings,
        Client $client,
        Logger $logger
    ) {
        parent::__construct($context);
        $this->jsonFactory = $jsonFactory;
        $this->config = $config;
        $this->settings = $settings;
        $this->client = $client;
        $this->logger = $logger;
    }

    /**
     * @return Json
     */
    public function execute()
    {
        $result = $this->jsonFactory->create();
        $request = $this->getRequest();
        [$scopeType, $scopeId] = $this->scope();

        $typedKey = trim((string) $request->getParam('api_key', ''));
        if ($typedKey !== '' && !$this->settings->isObscured($typedKey)) {
            if (!$this->settings->isValidApiKey($typedKey)) {
                return $result->setData(['ok' => false, 'message' => (string) __(
                    'This is not a Payvify API key: it must be pvf_live_ followed by 48 characters (0-9 and a-f).'
                )]);
            }
            $key = $typedKey;
        } else {
            $key = $this->config->decryptIfNeeded($this->config->getScopedValue('api_key', $scopeType, $scopeId));
            if (!$this->settings->isValidApiKey($key)) {
                return $result->setData(['ok' => false, 'message' => (string) __(
                    'No API key is saved for this scope. Paste the key from Dashboard > Developers on payvify.io, then test again.'
                )]);
            }
        }

        $typedBase = trim((string) $request->getParam('api_base', ''));
        $rawBase = $typedBase !== '' ? $typedBase : $this->config->getScopedValue('api_base', $scopeType, $scopeId);
        $base = $this->settings->normalizeBaseUrl($rawBase === '' ? SettingsValidator::DEFAULT_API_BASE : $rawBase);
        if ($base === null) {
            return $result->setData(['ok' => false, 'message' => (string) __(
                'The Payvify URL must be an https address with no path, such as https://payvify.io.'
            )]);
        }

        $answer = $this->client->testConnection($base, $key);
        $this->logger->debug('Test connection to ' . $base . ': ' . $answer['result'] . ' (HTTP ' . $answer['status'] . ').');
        switch ($answer['result']) {
            case 'valid':
                $data = ['ok' => true, 'message' => (string) __('Connected. Payvify accepted the API key.')];
                break;
            case 'invalid_key':
                $data = ['ok' => false, 'message' => (string) __(
                    'Payvify did not accept this API key. Copy it again from Dashboard > Developers on payvify.io (a new key replaces the old one).'
                )];
                break;
            case 'suspended':
                $data = ['ok' => false, 'message' => (string) __(
                    'The key is valid but the Payvify account is suspended. Contact Payvify support.'
                )];
                break;
            default:
                $data = ['ok' => false, 'message' => (string) __(
                    'Payvify could not be reached (%1). Check the Payvify URL and that this server can make outgoing https requests.',
                    $answer['status'] > 0 ? 'HTTP ' . $answer['status'] : ($answer['error'] !== '' ? $answer['error'] : 'no answer')
                )];
        }

        return $result->setData($data);
    }

    /**
     * The configuration scope the admin is editing.
     *
     * @return array{0: string, 1: int|null}
     */
    private function scope(): array
    {
        $request = $this->getRequest();
        $store = (int) $request->getParam('store');
        if ($store > 0) {
            return [ScopeInterface::SCOPE_STORES, $store];
        }
        $website = (int) $request->getParam('website');
        if ($website > 0) {
            return [ScopeInterface::SCOPE_WEBSITES, $website];
        }

        return [ScopeConfigInterface::SCOPE_TYPE_DEFAULT, null];
    }
}
