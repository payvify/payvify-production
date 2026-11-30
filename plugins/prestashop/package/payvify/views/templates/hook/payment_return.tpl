{**
 * Payvify crypto payments for PrestaShop.
 *
 * @author    Payvify
 * @copyright 2026 Payvify
 * @license   MIT License. Copyright (c) 2026 Payvify. See LICENSE.md in this module.
 *}
<section class="payvify-payment-return" id="payvify-payment-return" aria-live="polite">
  {if $payvify_status == 'paid'}
    <h3>{l s='Payment received' mod='payvify'}</h3>
    <p>{l s='Your crypto payment for order %s is confirmed. Thank you.' sprintf=[$payvify_reference] mod='payvify'}</p>
  {elseif $payvify_status == 'confirming'}
    <h3>{l s='Payment seen, waiting for confirmation' mod='payvify'}</h3>
    <p>{l s='Your payment for order %s was seen on the network. The order is confirmed automatically once the network confirms it; you can close this page.' sprintf=[$payvify_reference] mod='payvify'}</p>
    <p><a class="btn btn-secondary" href="{$payvify_pay_url|escape:'htmlall':'UTF-8'}">{l s='Open the payment page' mod='payvify'}</a></p>
  {elseif $payvify_status == 'awaiting'}
    <h3>{l s='Waiting for your crypto payment' mod='payvify'}</h3>
    <p>{l s='Order %s is saved, but the payment has not arrived yet.' sprintf=[$payvify_reference] mod='payvify'}</p>
    <p>{l s='If you already paid, the order is confirmed automatically once the network confirms the payment. If you have not paid yet, continue here:' mod='payvify'}</p>
    <p><a class="btn btn-primary" href="{$payvify_pay_url|escape:'htmlall':'UTF-8'}">{l s='Pay with crypto' mod='payvify'}</a></p>
  {elseif $payvify_status == 'review'}
    <h3>{l s='We are checking your payment' mod='payvify'}</h3>
    <p>{l s='A payment for order %s arrived and the shop is checking it. You will hear from us soon.' sprintf=[$payvify_reference] mod='payvify'}</p>
  {else}
    <p>{l s='Order reference: %s' sprintf=[$payvify_reference] mod='payvify'}</p>
  {/if}
  <p><small>{l s='A question about your payment?' mod='payvify'} <a href="{$payvify_contact_url|escape:'htmlall':'UTF-8'}">{l s='Contact %s' sprintf=[$payvify_shop_name] mod='payvify'}</a></small></p>
</section>
