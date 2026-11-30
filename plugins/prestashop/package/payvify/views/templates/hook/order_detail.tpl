{**
 * Payvify crypto payments for PrestaShop.
 *
 * @author    Payvify
 * @copyright 2026 Payvify
 * @license   MIT License. Copyright (c) 2026 Payvify. See LICENSE.md in this module.
 *}
<section class="box payvify-order-detail" id="payvify-order-detail">
  <h3>{l s='Crypto payment' mod='payvify'}</h3>
  <p>{l s='This order is waiting for your crypto payment. If you already paid, it is confirmed automatically once the network confirms the payment.' mod='payvify'}</p>
  <p><a class="btn btn-primary" href="{$payvify_pay_url|escape:'htmlall':'UTF-8'}">{l s='Pay with crypto' mod='payvify'}</a></p>
</section>
