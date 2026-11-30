<?php
// Payvify for OpenCart 1.0.0 (MIT, Copyright (c) 2026 Payvify). Storefront texts.
if (!defined('DIR_OPENCART')) {
	exit;
}

// Text
$_['text_title']                  = 'Pay with crypto';
$_['text_description']            = 'Pay with USDC, USDT, Bitcoin, Ethereum, Solana and more. You choose the coin on the next page; the payment goes straight to the merchant\'s wallet.';
$_['text_redirect']               = 'After you confirm, you go to the Payvify payment page to finish the payment.';

// Order notes. OpenCart 4.0 shows notes to the customer on the order page, so they stay factual.
// %s values are cleaned before use (ids, amounts, coin codes and transaction hashes only).
$_['text_note_created']           = 'Payvify invoice %s created for %s %s. Waiting for the crypto payment.';
$_['text_note_created_converted'] = 'Payvify invoice %s created for %s %s (order total %s %s converted at 1 %s = %s %s with the store\'s exchange rates). Waiting for the crypto payment.';
$_['text_note_reused']            = 'Payvify invoice %s for %s %s was already open for this order and is used again. Waiting for the crypto payment.';
$_['text_note_reused_converted']  = 'Payvify invoice %s for %s %s (order total %s %s converted at 1 %s = %s %s with the store\'s exchange rates) was already open for this order and is used again. Waiting for the crypto payment.';
$_['text_note_paid']              = 'Payvify payment confirmed: %s %s on %s. Transaction: %s';
$_['text_note_expired']           = 'Payvify invoice expired without payment (%s).';
$_['text_note_amount']            = 'Payvify payment needs a manual check: invoice %s was paid with %s, but the order total is %s. The order status was not changed. Transaction: %s';
$_['text_note_unverified']        = 'Payvify reports invoice %s as paid, but this update did not include the EUR amount, so it was not checked against the order total of %s. The order status was not changed; confirm the payment in your Payvify dashboard. Transaction: %s';
$_['text_note_closed']            = 'Payvify payment received for invoice %s, but the order is %s. The order status was not changed; please review it. Transaction: %s';
$_['text_not_reported']           = 'not reported';
$_['text_note_duplicate']         ='A second Payvify payment was received for this order (invoice %s, %s). The order was already paid; review it and refund the customer from your wallet if it was a duplicate. Transaction: %s';

// Error
$_['error_order']                 = 'Your order could not be found. Please go back to the cart and try again.';
$_['error_payment_method']        = 'Please choose the crypto payment method again.';
$_['error_order_closed']          = 'This order can no longer be paid. Please contact the store.';
$_['error_cart_changed']          = 'Your cart changed after you started the payment. Please confirm your order again.';
$_['error_currency']              = 'Crypto payments are not available in this currency. Please choose another currency or payment method.';
$_['error_start']                 = 'We could not start the crypto payment. Please try again or choose another payment method.';
$_['error_expired']               = 'The crypto payment window closed before a payment arrived. You can confirm the order again to get a new payment page.';
