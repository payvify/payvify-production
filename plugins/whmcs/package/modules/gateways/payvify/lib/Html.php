<?php
/**
 * Payvify crypto payments for WHMCS.
 *
 * @author    Payvify
 * @copyright 2026 Payvify
 * @license   MIT License. Copyright (c) 2026 Payvify. See LICENSE.txt in this folder's parent.
 * @link      https://payvify.io/integrations/whmcs
 */
namespace Payvify\Whmcs;

if (!defined('WHMCS')) {
    die('This file cannot be accessed directly');
}

/**
 * The small pieces of HTML the module prints. Every value is escaped here.
 * Class names are the Bootstrap ones WHMCS themes and the admin area use.
 */
final class Html
{
    /**
     * @param mixed $value
     *
     * @return string
     */
    public static function e($value)
    {
        return htmlspecialchars(is_scalar($value) ? (string) $value : '', ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
    }

    /**
     * An alert box.
     *
     * @param string $type success, info, warning or danger
     * @param string $text plain text
     *
     * @return string
     */
    public static function alert($type, $text)
    {
        $type = in_array($type, array('success', 'info', 'warning', 'danger'), true) ? $type : 'info';
        $role = $type === 'danger' || $type === 'warning' ? 'alert' : 'status';

        return '<div class="alert alert-' . $type . '" role="' . $role . '">' . self::e($text) . '</div>';
    }

    /**
     * The invoice page: description, notices and the Pay now form. The form posts
     * the invoice id and a signed token, so a Payvify invoice is created only when
     * the client clicks (WHMCS also submits it on the page shown after checkout).
     *
     * @param array $view action, invoiceid, token, label, description, flash (array|null), notice (string)
     *
     * @return string
     */
    public static function payForm(array $view)
    {
        $html = '<div class="payvify-payment">';
        if (!empty($view['flash']) && is_array($view['flash'])) {
            $html .= self::alert($view['flash']['type'] === 'error' ? 'danger' : 'info', $view['flash']['message']);
        }
        if (!empty($view['notice'])) {
            $html .= self::alert('info', $view['notice']);
        }
        if ($view['description'] !== '') {
            $html .= '<p class="payvify-description">' . self::e($view['description']) . '</p>';
        }
        $html .= '<form method="post" action="' . self::e($view['action']) . '" class="payvify-form"'
            . ' onsubmit="var b=this.querySelector(\'button\');if(b){b.disabled=true;}">'
            . '<input type="hidden" name="invoiceid" value="' . self::e($view['invoiceid']) . '">'
            . '<input type="hidden" name="token" value="' . self::e($view['token']) . '">'
            . '<button type="submit" class="btn btn-success">' . self::e($view['label']) . '</button>'
            . '</form></div>';

        return $html;
    }

    /**
     * Shown instead of the button when the invoice cannot be paid with Payvify.
     *
     * @param string $message
     * @param array|null $flash
     *
     * @return string
     */
    public static function unavailable($message, $flash = null)
    {
        $html = '<div class="payvify-payment">';
        if (is_array($flash) && !empty($flash['message']) && $flash['message'] !== $message) {
            $html .= self::alert($flash['type'] === 'error' ? 'danger' : 'info', $flash['message']);
        }

        return $html . self::alert('warning', $message) . '</div>';
    }
}
