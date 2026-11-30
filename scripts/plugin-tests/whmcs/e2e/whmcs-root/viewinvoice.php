<?php
// Fake WHMCS invoice page: prints what payvify_link() returns for the invoice,
// as the real viewinvoice.php does where the payment button goes.
require __DIR__ . '/init.php';
require_once __DIR__ . '/modules/gateways/payvify.php';

$id = isset($_GET['id']) ? (int) $_GET['id'] : 0;
header('Content-Type: text/html; charset=utf-8');
echo '<!doctype html><title>Invoice #' . $id . '</title>';
if (isset($_GET['paymentsuccess'])) {
    echo '<p id="paymentsuccess">Payment successful</p>';
}
echo payvify_link($GLOBALS['whmcs_gateway_params'] + ['invoiceid' => $id, 'langpaynow' => 'Pay Now']);
