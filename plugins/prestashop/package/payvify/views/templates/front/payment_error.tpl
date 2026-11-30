{**
 * Payvify crypto payments for PrestaShop.
 *
 * @author    Payvify
 * @copyright 2026 Payvify
 * @license   MIT License. Copyright (c) 2026 Payvify. See LICENSE.md in this module.
 *}
{extends file='page.tpl'}

{block name='page_title'}
  {l s='Crypto payment' mod='payvify'}
{/block}

{block name='page_content'}
  <section id="payvify-payment-error">
    <div class="alert alert-danger" role="alert">
      {if $payvify_error == 'currency'}
        {l s='Crypto payment is not available in this currency. Please choose another payment method.' mod='payvify'}
      {elseif $payvify_error == 'review'}
        {l s='A payment for this order was received and the shop is checking it. Please contact us if you have a question.' mod='payvify'}
      {elseif $payvify_error == 'not_awaiting'}
        {l s='This order no longer waits for a payment.' mod='payvify'}
      {elseif $payvify_error == 'unavailable'}
        {l s='Crypto payment is not available for this order. Please choose another payment method.' mod='payvify'}
      {else}
        {l s='We could not start the crypto payment. Please try again or choose another payment method.' mod='payvify'}
      {/if}
    </div>

    {if $payvify_reference}
      <p>{l s='Your order %s is saved.' sprintf=[$payvify_reference] mod='payvify'}</p>
    {/if}

    <div class="payvify-actions">
      {if $payvify_retry_url}
        <a class="btn btn-primary" href="{$payvify_retry_url|escape:'htmlall':'UTF-8'}">{l s='Try again' mod='payvify'}</a>
      {/if}
      {if $payvify_switch_url}
        <form method="post" action="{$payvify_switch_url|escape:'htmlall':'UTF-8'}" class="d-inline-block">
          <input type="hidden" name="payvify_switch" value="1">
          <button type="submit" class="btn btn-secondary">{l s='Choose another payment method' mod='payvify'}</button>
        </form>
      {/if}
      {if $payvify_checkout_url}
        <a class="btn btn-secondary" href="{$payvify_checkout_url|escape:'htmlall':'UTF-8'}">{l s='Back to checkout' mod='payvify'}</a>
      {/if}
    </div>

    <p class="mt-2">
      {if $payvify_reference}<a href="{$payvify_history_url|escape:'htmlall':'UTF-8'}">{l s='Your orders' mod='payvify'}</a> |{/if}
      <a href="{$payvify_contact_url|escape:'htmlall':'UTF-8'}">{l s='Contact us' mod='payvify'}</a>
    </p>
  </section>
{/block}
