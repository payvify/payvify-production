<?php
// Payvify for OpenCart 1.0.0 (MIT, Copyright (c) 2026 Payvify). Admin texts.
if (!defined('DIR_OPENCART')) {
	exit;
}

// Heading
$_['heading_title']                 = 'Payvify Crypto Payments';

// Text
$_['text_extension']                = 'Extensions';
$_['text_payvify']                  = '<a href="https://payvify.io/integrations/opencart" target="_blank" rel="noopener noreferrer">Payvify</a>';
$_['text_success']                  = 'Payvify settings saved.';
$_['text_edit']                     = 'Payvify settings';
$_['text_connection']               = 'Connection';
$_['text_checkout']                 = 'Checkout';
$_['text_orders']                   = 'Order statuses';
$_['text_checks']                   = 'Payment notifications and checks';
$_['text_log']                      = 'Payvify log';
$_['text_log_empty']                = 'The log is empty.';
$_['text_log_cleared']              = 'The Payvify log was cleared.';
$_['text_saved_secret']             = 'Saved (ends in %s). Leave blank to keep it.';
$_['text_not_saved']                = 'Not saved yet.';
$_['text_customer_choice']          = 'Customer chooses on the Payvify payment page (every coin enabled on your store)';
$_['text_copy']                     = 'Copy';
$_['text_copied']                   = 'Copied';

// Help
$_['help_status']                   = 'Shows the payment method at checkout. It is hidden while the API key, webhook secret or Payvify URL is missing.';
$_['help_title']                    = 'The name of the payment method at checkout.';
$_['help_description']              = 'Shown under the title in the confirm step.';
$_['help_api_key']                  = 'Payvify dashboard > Developers. Starts with pvf_live_.';
$_['help_webhook_secret']           = 'Payvify dashboard > Developers. Starts with whsec_.';
$_['help_url']                      = 'Leave https://payvify.io unless Payvify support gives you another address.';
$_['help_rail']                     = 'With the first option the customer picks any coin you have a payout address for (Payvify dashboard > Payment methods). Choose one coin to accept only that one.';
$_['help_order_status']             = 'Set when the customer is sent to the Payvify payment page.';
$_['help_paid_status']              = 'Set when Payvify confirms the payment on the blockchain.';
$_['help_geo_zone']                 = 'Offer crypto payments only to customers in this geo zone.';
$_['help_debug']                    = 'Writes each step to the Payvify log below. The API key and webhook secret are never written.';
$_['help_webhook_url']              = 'Sent to Payvify as the callback address with every invoice, so there is nothing to paste into the Payvify dashboard. If a firewall or Cloudflare rule blocks requests to your store, allow POST requests to this address.';
$_['help_opencart_cron']            = 'Payvify checks unpaid orders from OpenCart\'s cron every hour, in case a notification was blocked. OpenCart\'s cron runs only when your server calls %s (see Extensions > Cron Jobs).';
$_['help_cron_url']                 = 'For quicker checks, have your server call this address every 10 minutes (for example: wget -q -O - "this address"). Keep it private.';

// Entry
$_['entry_status']                  = 'Status';
$_['entry_title']                   = 'Title shown at checkout';
$_['entry_description']             = 'Description';
$_['entry_api_key']                 = 'API key';
$_['entry_webhook_secret']          = 'Webhook secret';
$_['entry_url']                     = 'Payvify URL';
$_['entry_rail']                    = 'Coins offered';
$_['entry_order_status']            = 'Order status while waiting for payment';
$_['entry_paid_status']             = 'Order status after payment';
$_['entry_geo_zone']                = 'Geo zone';
$_['entry_sort_order']              = 'Sort order';
$_['entry_debug']                   = 'Debug log';
$_['entry_webhook_url']             = 'Webhook URL';
$_['entry_opencart_cron']           = 'Hourly check';
$_['entry_cron_url']                = 'Check URL';

// Button
$_['button_test']                   = 'Test connection';
$_['button_clear_log']              = 'Clear log';
$_['button_check']                  = 'Check payment status now';

// Test connection
$_['text_test_valid']               = 'Connected. Payvify accepted the API key.';
$_['error_test_invalid_key']        = 'Payvify rejected the API key. Copy it again from Payvify dashboard > Developers.';
$_['error_test_suspended']          = 'The Payvify account for this API key is suspended. Contact Payvify support.';
$_['error_test_unreachable']        = 'Payvify could not be reached (%s). Check the Payvify URL and that your server can make outgoing HTTPS requests.';

// Notices
$_['text_notice_not_configured']    = 'Crypto payments are hidden at checkout until the API key and webhook secret are saved.';
$_['text_notice_currency']          = 'Crypto payments are hidden for orders in %s: Payvify takes USD or EUR, and OpenCart has no US Dollar exchange rate to convert from. Add the US Dollar under System > Localisation > Currencies (it can stay disabled for customers).';
$_['text_notice_converted']         = 'Orders in %s are converted to USD with OpenCart\'s exchange rates when the invoice is made. The rate used is saved on the order.';
$_['text_notice_https']             = 'Your store address starts with http://. Payvify needs a public address for payment notifications; use HTTPS on the live store.';
$_['text_cron_last']                = 'Last hourly check: %s.';
$_['text_cron_never']               = 'The hourly check has not run yet.';
$_['text_cron_missing']             = 'The hourly check is not registered. Uninstall and install the extension again to add it.';

// Order tab
$_['text_order_none']               = 'No Payvify invoice was created for this order.';
$_['text_order_intro']              = 'Payvify invoices for this order, newest first. The payment goes straight to your wallet; refunds are sent from your wallet.';
$_['text_order_checking']           = 'Checking...';
$_['text_order_checked']            = 'Checked %s invoice(s). Reloading the page...';
$_['text_order_check_failed']       = 'The check could not reach your storefront. The hourly check will try again.';
$_['column_invoice']                = 'Invoice';
$_['column_status']                 = 'Status';
$_['column_amount']                 = 'Amount';
$_['column_payment']                = 'Payment';
$_['column_created']                = 'Created';
$_['column_expires']                = 'Expires';
$_['text_status_pending']           = 'Waiting for payment';
$_['text_status_confirming']        = 'Payment seen, confirming';
$_['text_status_paid']              = 'Paid';
$_['text_status_expired']           = 'Expired';
$_['text_status_review']            = 'Paid, needs review';
$_['text_status_unverified']        = 'Paid, amount not checked';
$_['text_status_replaced']          = 'Replaced by a newer invoice';
$_['text_converted']                = '%s %s at 1 %s = %s USD';
$_['text_view_transaction']         = 'View transaction';

// Error
$_['error_permission']              = 'You do not have permission to change the Payvify settings.';
$_['error_warning']                 = 'Please check the highlighted fields.';
$_['error_title']                   = 'Enter a title of 1 to 64 characters.';
$_['error_description']             = 'Keep the description under 500 characters.';
$_['error_api_key']                 = 'The API key must start with pvf_live_ followed by 48 characters (0-9, a-f).';
$_['error_api_key_required']        = 'Enter your API key to enable crypto payments.';
$_['error_webhook_secret']          = 'The webhook secret must start with whsec_ followed by 48 characters (0-9, a-f).';
$_['error_webhook_secret_required'] = 'Enter your webhook secret to enable crypto payments.';
$_['error_url']                     = 'Enter an https:// address, for example https://payvify.io.';
$_['error_rail']                    = 'Choose one of the listed options.';
$_['error_order_status']            = 'Choose an order status.';
$_['error_paid_status']             = 'Choose an order status.';
$_['error_paid_status_same']        = 'Choose a different status from the one used while waiting for payment.';
$_['error_geo_zone']                = 'Choose a geo zone.';
$_['error_sort_order']              = 'Enter a whole number.';
$_['error_method']                  = 'Use the form to send this request.';
