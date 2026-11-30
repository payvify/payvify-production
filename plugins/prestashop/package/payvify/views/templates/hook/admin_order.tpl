{**
 * Payvify crypto payments for PrestaShop.
 *
 * @author    Payvify
 * @copyright 2026 Payvify
 * @license   MIT License. Copyright (c) 2026 Payvify. See LICENSE.md in this module.
 *}
<div class="card mt-2" id="payvify-order-panel">
  <div class="card-header">
    <h3 class="card-header-title">{l s='Payvify crypto payment' mod='payvify'}</h3>
  </div>
  <div class="card-body">
    {if $payvify_review_count > 0}
      <div class="alert alert-warning" role="alert">
        <p class="alert-text">{l s='A Payvify payment on this order needs your review. Read the notes below before you ship.' mod='payvify'}</p>
      </div>
    {/if}

    {if $payvify_invoices}
      <div class="table-responsive">
        <table class="table">
          <thead>
            <tr>
              <th scope="col">{l s='Invoice' mod='payvify'}</th>
              <th scope="col">{l s='Status' mod='payvify'}</th>
              <th scope="col">{l s='Amount' mod='payvify'}</th>
              <th scope="col">{l s='Paid with' mod='payvify'}</th>
              <th scope="col">{l s='Transaction' mod='payvify'}</th>
              <th scope="col">{l s='Created (UTC)' mod='payvify'}</th>
            </tr>
          </thead>
          <tbody>
            {foreach from=$payvify_invoices item=invoice}
              <tr>
                <td><code>{$invoice.invoice_id|escape:'htmlall':'UTF-8'}</code></td>
                <td>
                  {if $invoice.status == 'pending'}{l s='Waiting for payment' mod='payvify'}
                  {elseif $invoice.status == 'confirming'}{l s='Payment seen, confirming' mod='payvify'}
                  {elseif $invoice.status == 'paid'}<span class="badge badge-success">{l s='Paid' mod='payvify'}</span>
                  {elseif $invoice.status == 'expired'}{l s='Expired' mod='payvify'}
                  {elseif $invoice.status == 'review'}<span class="badge badge-warning">{l s='Needs your review' mod='payvify'}</span>
                  {else}{$invoice.status|escape:'htmlall':'UTF-8'}{/if}
                  {if $invoice.expires_at && ($invoice.status == 'pending' || $invoice.status == 'confirming')}
                    <br><small class="text-muted">{l s='Expires' mod='payvify'} {$invoice.expires_at|escape:'htmlall':'UTF-8'} UTC</small>
                  {/if}
                </td>
                <td>
                  {$invoice.amount|escape:'htmlall':'UTF-8'}
                  {if $invoice.converted}
                    <br><small class="text-muted">{l s='Order total' mod='payvify'} {$invoice.order_amount|escape:'htmlall':'UTF-8'}, {l s='rate' mod='payvify'} {$invoice.rate|escape:'htmlall':'UTF-8'}</small>
                  {/if}
                </td>
                <td>
                  {if $invoice.paid_with}
                    {$invoice.paid_with|escape:'htmlall':'UTF-8'}{if $invoice.network_name} {l s='on' mod='payvify'} {$invoice.network_name|escape:'htmlall':'UTF-8'}{/if}
                  {else}-{/if}
                </td>
                <td>
                  {if $invoice.tx_url}
                    <a href="{$invoice.tx_url|escape:'htmlall':'UTF-8'}" target="_blank" rel="noopener noreferrer" title="{$invoice.tx_hash|escape:'htmlall':'UTF-8'}">{$invoice.tx_short|escape:'htmlall':'UTF-8'}</a>
                  {elseif $invoice.tx_hash}
                    <code>{$invoice.tx_short|escape:'htmlall':'UTF-8'}</code>
                  {else}-{/if}
                </td>
                <td>{$invoice.created_at|escape:'htmlall':'UTF-8'}</td>
              </tr>
            {/foreach}
          </tbody>
        </table>
      </div>
    {else}
      <p>{l s='No Payvify invoice was created for this order yet.' mod='payvify'}</p>
    {/if}

    {if $payvify_pay_url}
      <div class="form-group">
        <label for="payvify-pay-link">{l s='Payment link for the customer. It opens the open invoice, or creates a new one when the last one expired.' mod='payvify'}</label>
        <input type="text" class="form-control" id="payvify-pay-link" readonly value="{$payvify_pay_url|escape:'htmlall':'UTF-8'}" onclick="this.select()">
      </div>
    {/if}

    {if $payvify_notes}
      <h4>{l s='Payvify notes' mod='payvify'}</h4>
      <ul class="list-unstyled">
        {foreach from=$payvify_notes item=note}
          <li class="mb-1{if $note.kind == 'review'} text-danger{/if}">
            <small class="text-muted">{$note.created_at|escape:'htmlall':'UTF-8'} UTC</small>
            {if $note.kind == 'review'}<strong>{l s='Review:' mod='payvify'}</strong>{/if}
            {$note.message|escape:'htmlall':'UTF-8'}
          </li>
        {/foreach}
      </ul>
    {/if}

    {if $payvify_dashboard_url}
      <p class="mb-0"><a href="{$payvify_dashboard_url|escape:'htmlall':'UTF-8'}" target="_blank" rel="noopener noreferrer">{l s='Open your Payvify dashboard' mod='payvify'}</a></p>
    {/if}
  </div>
</div>
