<?php
// Fake WHMCS bootstrap for the e2e run. The module's entry files require this
// as "init.php" from the WHMCS root, exactly as on a real install. It loads the
// harness stubs with the JSON-file store (PAYVIFY_HARNESS_DB), the gateway
// settings from /state/params.json and every hook file, like WHMCS does.
if (!defined('WHMCS')) {
    define('WHMCS', true);
}
if (!defined('ROOTDIR')) {
    define('ROOTDIR', __DIR__);
}
if (PHP_SAPI !== 'cli' && session_status() !== PHP_SESSION_ACTIVE) {
    session_start();
}
require_once __DIR__ . '/harness-stubs.php';

$GLOBALS['whmcs_gateway_params'] = json_decode((string) @file_get_contents('/state/params.json'), true) ?: [];
foreach (glob(__DIR__ . '/includes/hooks/*.php') ?: [] as $hookFile) {
    require_once $hookFile;
}
