{**
 * Payvify crypto payments for PrestaShop.
 *
 * @author    Payvify
 * @copyright 2026 Payvify
 * @license   MIT License. Copyright (c) 2026 Payvify. See LICENSE.md in this module.
 *}
<div class="panel" id="payvify-status">
  <h3><i class="icon-info-circle"></i> {l s='Payvify crypto payments' mod='payvify'} {$payvify_version|escape:'htmlall':'UTF-8'}</h3>

  {if $payvify_problems}
    <div class="alert alert-warning">
      <p><strong>{l s='Payvify is not shown at checkout yet:' mod='payvify'}</strong></p>
      <ul>
        {foreach from=$payvify_problems item=problem}
          <li>
            {if $problem == 'disabled'}{l s='The "Enabled" switch below is off.' mod='payvify'}
            {elseif $problem == 'api_key'}{l s='No API key is saved. Copy it from Dashboard > Developers on payvify.io.' mod='payvify'}
            {elseif $problem == 'webhook_secret'}{l s='No webhook secret is saved. Copy it from Dashboard > Developers on payvify.io.' mod='payvify'}
            {elseif $problem == 'api_base'}{l s='The Payvify URL is not valid. Use https://payvify.io.' mod='payvify'}
            {elseif $problem == 'order_state'}{l s='The "Awaiting Payvify payment" order status is missing. Reset the module in the Module Manager.' mod='payvify'}
            {/if}
          </li>
        {/foreach}
      </ul>
    </div>
  {else}
    <div class="alert alert-success">{l s='Payvify is ready: customers see it at checkout. Make a small test payment (for example 1 USD in USDC on Base or Solana) to check the whole flow.' mod='payvify'}</div>
  {/if}

  {if $payvify_unconvertible}
    <div class="alert alert-warning">
      <p>{l s='Payvify is hidden for carts in these currencies, because the shop has no USD exchange rate for them:' mod='payvify'} <strong>{$payvify_unconvertible|escape:'htmlall':'UTF-8'}</strong></p>
      <p>{l s='Carts in USD and EUR always work. For other currencies, add USD under International > Localization > Currencies and keep the exchange rates up to date; the module converts the order total to USD with them.' mod='payvify'}</p>
    </div>
  {/if}

  <div class="form-group">
    <label for="payvify-webhook-url">{l s='Webhook address' mod='payvify'}</label>
    <input type="text" class="form-control" id="payvify-webhook-url" readonly value="{$payvify_webhook_url|escape:'htmlall':'UTF-8'}" onclick="this.select()">
    <p class="help-block">{l s='Payvify sends payment confirmations to this address. The module sends it with every invoice, so you do not paste it anywhere. If a firewall or a Cloudflare rule blocks requests from outside, allow POST requests to it.' mod='payvify'}</p>
    {if !$payvify_webhook_is_https}
      <p class="text-warning">{l s='This address is not https. Payvify delivers webhooks only to public https addresses, so turn on SSL (Shop Parameters > General) before you take payments. Until then, orders are updated by the status checks below.' mod='payvify'}</p>
    {/if}
  </div>

  <div class="form-group">
    <label for="payvify-cron-url">{l s='Status check address (cron)' mod='payvify'}</label>
    <input type="text" class="form-control" id="payvify-cron-url" readonly value="{$payvify_cron_url|escape:'htmlall':'UTF-8'}" onclick="this.select()">
    <p class="help-block">{l s='If webhooks are blocked, the module still finds payments: it asks Payvify when the customer comes back from the payment page, when you open the order, and every time this address is called. Call it every 10 minutes from your hosting control panel, for example:' mod='payvify'}</p>
    <pre>*/10 * * * * curl -fsS "{$payvify_cron_url|escape:'htmlall':'UTF-8'}" &gt; /dev/null</pre>
    <p class="help-block">
      {if $payvify_last_poll}
        {l s='Last run:' mod='payvify'} {$payvify_last_poll|escape:'htmlall':'UTF-8'} UTC.
        {l s='Invoices checked:' mod='payvify'} {$payvify_last_poll_counts.checked|escape:'htmlall':'UTF-8'},
        {l s='paid:' mod='payvify'} {$payvify_last_poll_counts.paid|escape:'htmlall':'UTF-8'},
        {l s='expired:' mod='payvify'} {$payvify_last_poll_counts.expired|escape:'htmlall':'UTF-8'},
        {l s='to review:' mod='payvify'} {$payvify_last_poll_counts.review|escape:'htmlall':'UTF-8'},
        {l s='errors:' mod='payvify'} {$payvify_last_poll_counts.errors|escape:'htmlall':'UTF-8'}.
      {else}
        {l s='Not called yet.' mod='payvify'}
      {/if}
    </p>
  </div>

  <form method="post" action="{$payvify_action_url|escape:'htmlall':'UTF-8'}">
    <button type="submit" name="submitPayvifyTestConnection" value="1" class="btn btn-default">
      <i class="icon-refresh"></i> {l s='Test connection' mod='payvify'}
    </button>
    <button type="submit" name="submitPayvifyNewCronToken" value="1" class="btn btn-link" onclick="return confirm('{l s='Create a new status check address? The current one stops working.' mod='payvify' js=1}');">
      {l s='Create a new status check address' mod='payvify'}
    </button>
    <p class="help-block">{l s='Test connection uses the saved API key and Payvify URL: save your settings first.' mod='payvify'}</p>
  </form>
</div>
