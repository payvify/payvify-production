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

use Magento\Framework\App\Config\ScopeConfigInterface;
use Magento\Framework\Encryption\EncryptorInterface;
use Magento\Framework\UrlInterface;
use Magento\Store\Model\ScopeInterface;
use Magento\Store\Model\StoreManagerInterface;

/**
 * Reads the module settings (Stores > Configuration > Sales > Payment Methods > Payvify).
 *
 * Every value is validated on the way out, so a hand-edited or half-saved
 * setting can never reach the Payvify API in a shape it does not expect.
 */
class Config
{
    public const METHOD_CODE = 'payvify';

    public const MODULE_VERSION = '1.0.0';

    public const XML_PATH_PREFIX = 'payment/payvify/';

    public const WEBHOOK_PATH = 'payvify/webhook';

    public const RETURN_PATH = 'payvify/return';

    public const REDIRECT_PATH = 'payvify/redirect';

    /** @var ScopeConfigInterface */
    private $scopeConfig;

    /** @var EncryptorInterface */
    private $encryptor;

    /** @var StoreManagerInterface */
    private $storeManager;

    /** @var SettingsValidator */
    private $settings;

    /** @var Rails */
    private $rails;

    public function __construct(
        ScopeConfigInterface $scopeConfig,
        EncryptorInterface $encryptor,
        StoreManagerInterface $storeManager,
        SettingsValidator $settings,
        Rails $rails
    ) {
        $this->scopeConfig = $scopeConfig;
        $this->encryptor = $encryptor;
        $this->storeManager = $storeManager;
        $this->settings = $settings;
        $this->rails = $rails;
    }

    /**
     * A raw setting of a store view, trimmed ('' when not set).
     */
    public function getValue(string $field, ?int $storeId = null): string
    {
        $value = $this->scopeConfig->getValue(self::XML_PATH_PREFIX . $field, ScopeInterface::SCOPE_STORE, $storeId);

        return is_scalar($value) ? trim((string) $value) : '';
    }

    /**
     * A raw setting at any configuration scope (used by the admin Test connection button).
     *
     * @param string $scopeType "default", "websites" or "stores"
     * @param int|null $scopeId the website or store view id
     */
    public function getScopedValue(string $field, string $scopeType, ?int $scopeId): string
    {
        if ($scopeType === ScopeInterface::SCOPE_WEBSITES || $scopeType === ScopeInterface::SCOPE_WEBSITE) {
            $value = $this->scopeConfig->getValue(self::XML_PATH_PREFIX . $field, ScopeInterface::SCOPE_WEBSITE, $scopeId);
        } elseif ($scopeType === ScopeInterface::SCOPE_STORES || $scopeType === ScopeInterface::SCOPE_STORE) {
            $value = $this->scopeConfig->getValue(self::XML_PATH_PREFIX . $field, ScopeInterface::SCOPE_STORE, $scopeId);
        } else {
            $value = $this->scopeConfig->getValue(self::XML_PATH_PREFIX . $field, ScopeConfigInterface::SCOPE_TYPE_DEFAULT);
        }

        return is_scalar($value) ? trim((string) $value) : '';
    }

    public function isActive(?int $storeId = null): bool
    {
        return $this->scopeConfig->isSetFlag(self::XML_PATH_PREFIX . 'active', ScopeInterface::SCOPE_STORE, $storeId);
    }

    public function getTitle(?int $storeId = null): string
    {
        return $this->settings->cleanText(
            $this->getValue('title', $storeId),
            SettingsValidator::TITLE_MAX,
            SettingsValidator::DEFAULT_TITLE
        );
    }

    public function getDescription(?int $storeId = null): string
    {
        return $this->settings->cleanText(
            $this->getValue('description', $storeId),
            SettingsValidator::DESCRIPTION_MAX,
            SettingsValidator::DEFAULT_DESCRIPTION
        );
    }

    /**
     * The API key, or '' when it is not set or not in the pvf_live_ format.
     */
    public function getApiKey(?int $storeId = null): string
    {
        $key = $this->decryptIfNeeded($this->getValue('api_key', $storeId));

        return $this->settings->isValidApiKey($key) ? $key : '';
    }

    /**
     * The webhook secret, or '' when it is not set or not in the whsec_ format.
     */
    public function getWebhookSecret(?int $storeId = null): string
    {
        $secret = $this->decryptIfNeeded($this->getValue('webhook_secret', $storeId));

        return $this->settings->isValidWebhookSecret($secret) ? $secret : '';
    }

    /**
     * The Payvify URL, normalised (e.g. "https://payvify.io"), or '' when it is not acceptable.
     */
    public function getApiBase(?int $storeId = null): string
    {
        $raw = $this->getValue('api_base', $storeId);
        $normalized = $this->settings->normalizeBaseUrl($raw === '' ? SettingsValidator::DEFAULT_API_BASE : $raw);

        return $normalized ?? '';
    }

    /**
     * "customer_choice" or one of the 22 network:CURRENCY pairs.
     */
    public function getCoins(?int $storeId = null): string
    {
        return $this->rails->normalizeChoice($this->getValue('coins', $storeId));
    }

    public function isDebug(?int $storeId = null): bool
    {
        return $this->scopeConfig->isSetFlag(self::XML_PATH_PREFIX . 'debug', ScopeInterface::SCOPE_STORE, $storeId);
    }

    /**
     * True when the store view has everything needed to take a payment.
     */
    public function isReady(?int $storeId = null): bool
    {
        return $this->getApiKey($storeId) !== ''
            && $this->getWebhookSecret($storeId) !== ''
            && $this->getApiBase($storeId) !== '';
    }

    /**
     * The secure storefront address of a store view, e.g. "https://shop.example/" (with the
     * store code when the store adds it to URLs).
     */
    public function getStoreBaseUrl(int $storeId): string
    {
        return (string) $this->storeManager->getStore($storeId)->getBaseUrl(UrlInterface::URL_TYPE_LINK, true);
    }

    /**
     * Where Payvify sends payment notifications for orders of this store view. It is sent as
     * callback_url with every invoice, so nothing has to be pasted into Payvify.
     */
    public function getWebhookUrl(int $storeId): string
    {
        return $this->getStoreBaseUrl($storeId) . self::WEBHOOK_PATH;
    }

    /**
     * @param array<string, string> $query
     */
    public function getReturnUrl(int $storeId, array $query): string
    {
        return $this->getStoreBaseUrl($storeId) . self::RETURN_PATH . ($query ? '?' . http_build_query($query) : '');
    }

    /**
     * @param array<string, string> $query
     */
    public function getRedirectUrl(int $storeId, array $query = []): string
    {
        return $this->getStoreBaseUrl($storeId) . self::REDIRECT_PATH . ($query ? '?' . http_build_query($query) : '');
    }

    /**
     * Every valid webhook secret configured on this installation, with the store views that
     * use it. The preferred store view (the one the request arrived on) comes first.
     *
     * @return array<string, int[]> secret => store view ids
     */
    public function getWebhookSecrets(?int $preferredStoreId = null): array
    {
        $byStore = [];
        if ($preferredStoreId !== null && $preferredStoreId > 0) {
            $byStore[$preferredStoreId] = $this->getWebhookSecret($preferredStoreId);
        }
        foreach ($this->storeManager->getStores() as $store) {
            $id = (int) $store->getId();
            if ($id > 0 && !array_key_exists($id, $byStore)) {
                $byStore[$id] = $this->getWebhookSecret($id);
            }
        }
        $out = [];
        foreach ($byStore as $id => $secret) {
            if ($secret !== '') {
                $out[$secret][] = (int) $id;
            }
        }

        return $out;
    }

    /**
     * Magento decrypts the key and the secret itself (config.xml declares them encrypted).
     * A value that still looks like Magento ciphertext ("<key version>:<cipher>:<data>") is
     * decrypted here, so the module also works where that declaration is not applied.
     */
    public function decryptIfNeeded(string $value): string
    {
        if ($value === '' || preg_match('/^\d+:\d+:\S+$/', $value) !== 1) {
            return $value;
        }
        try {
            return trim((string) $this->encryptor->decrypt($value));
        } catch (\Throwable $e) {
            return '';
        }
    }
}
