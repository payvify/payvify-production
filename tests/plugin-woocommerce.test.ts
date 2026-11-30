import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { WOOCOMMERCE_PLUGIN_PHP } from "../src/lib/woocommerce-plugin";
import { MAINNET_RAILS } from "../src/lib/rail-controls";

/**
 * Static checks of the WordPress plugins: the generated module that
 * /api/docs/woocommerce-plugin serves (src/lib/woocommerce-plugin.ts, written by
 * scripts/build-plugins.mjs from plugins/woocommerce) and the Easy Digital
 * Downloads plugin. Behaviour is tested in PHP by
 * scripts/plugin-tests/wordpress (unit harness and real WordPress in Docker).
 */

const ROOT = join(__dirname, "..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8").replace(/\r\n/g, "\n");
const WC_SOURCE = "plugins/woocommerce/package/payvify-woocommerce/payvify-woocommerce.php";
const EDD_SOURCE = "plugins/easy-digital-downloads/package/payvify-edd/payvify-edd.php";
const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
/** A pair listed as a quoted key with its label, as check-plugins expects ('base:USDC' => 'USDC on Base'). */
const pairPattern = (key: string) => new RegExp(`'${key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}'\\s*=>\\s*'[^']+'`);

test("woocommerce module: generated from the plugin source (run build-plugins after editing it)", () => {
  assert.equal(WOOCOMMERCE_PLUGIN_PHP, read(WC_SOURCE));
});

test("woocommerce module: version 2.0.0 everywhere", () => {
  assert.match(WOOCOMMERCE_PLUGIN_PHP, /\n \* Version:\s+2\.0\.0\n/);
  assert.ok(WOOCOMMERCE_PLUGIN_PHP.includes("define( 'PAYVIFY_WC_VERSION', '2.0.0' );"));
  const meta = JSON.parse(read("plugins/woocommerce/plugin.json"));
  assert.equal(meta.version, "2.0.0");
  assert.equal(meta.fileName, "payvify-woocommerce.zip");
  assert.deepEqual(meta.phpModule, {
    file: "payvify-woocommerce/payvify-woocommerce.php",
    module: "src/lib/woocommerce-plugin.ts",
    constName: "WOOCOMMERCE_PLUGIN_PHP",
  });
  assert.match(read("plugins/woocommerce/package/payvify-woocommerce/readme.txt"), /\nStable tag: 2\.0\.0\n/);
});

test("woocommerce module: HPOS and Cart and Checkout blocks are both declared", () => {
  for (const feature of ["custom_order_tables", "cart_checkout_blocks"]) {
    assert.ok(
      WOOCOMMERCE_PLUGIN_PHP.includes(`FeaturesUtil::declare_compatibility( '${feature}', PAYVIFY_WC_FILE, true );`),
      feature
    );
  }
  assert.match(WOOCOMMERCE_PLUGIN_PHP, /add_action\(\s*'woocommerce_blocks_payment_method_type_registration',\s*function \( \$registry \) \{\s*\$registry->register\( new Payvify_WC_Blocks_Payment_Method\(\) \);/);
  assert.ok(WOOCOMMERCE_PLUGIN_PHP.includes("extends \\Automattic\\WooCommerce\\Blocks\\Payments\\Integrations\\AbstractPaymentMethodType {"));
  assert.ok(WOOCOMMERCE_PLUGIN_PHP.includes("wp_register_script( 'payvify-blocks', '', array( 'wc-blocks-registry', 'wc-settings', 'wp-element', 'wp-html-entities' ), PAYVIFY_WC_VERSION, true );"));
  assert.ok(WOOCOMMERCE_PLUGIN_PHP.includes("wp_add_inline_script( 'payvify-blocks', Payvify_WC_Plugin::blocks_script() );"));
  assert.ok(WOOCOMMERCE_PLUGIN_PHP.includes("wc.wcBlocksRegistry.registerPaymentMethod( {"));
  assert.ok(WOOCOMMERCE_PLUGIN_PHP.includes("canMakePayment: function ( args ) {"));
});

test("woocommerce module: all 22 network and coin pairs, with the customer-choice default", () => {
  assert.equal(MAINNET_RAILS.length, 22);
  for (const rail of MAINNET_RAILS) {
    assert.match(WOOCOMMERCE_PLUGIN_PHP, pairPattern(rail.key), `${rail.key} missing`);
  }
  assert.ok(WOOCOMMERCE_PLUGIN_PHP.includes("'Customer chooses on the Payvify payment page (every coin enabled on your store)'"));
  assert.ok(WOOCOMMERCE_PLUGIN_PHP.includes("'default'     => Payvify_WC_Rules::COINS_ANY,"), "customer choice is the default");
});

test("woocommerce module: compatibility with 1.x (gateway id, webhook endpoint, order meta, class name)", () => {
  assert.ok(WOOCOMMERCE_PLUGIN_PHP.includes("const GATEWAY_ID       = 'payvify_crypto';"));
  assert.ok(WOOCOMMERCE_PLUGIN_PHP.includes("const WEBHOOK_API    = 'wc_payvify_gateway';"));
  assert.ok(WOOCOMMERCE_PLUGIN_PHP.includes("add_action( 'woocommerce_api_' . self::WEBHOOK_API, array( __CLASS__, 'handle_webhook' ) );"));
  assert.ok(WOOCOMMERCE_PLUGIN_PHP.includes("WC()->api_request_url( Payvify_WC_Plugin::WEBHOOK_API )"));
  assert.ok(WOOCOMMERCE_PLUGIN_PHP.includes("class WC_Gateway_Payvify extends WC_Payment_Gateway {"));
  for (const key of ["_payvify_invoice_id", "_payvify_payment_url", "_payvify_expires_at", "_payvify_amount_currency", "_payvify_tx_hash"]) {
    assert.ok(WOOCOMMERCE_PLUGIN_PHP.includes(`'${key}'`), key);
  }
});

test("woocommerce module: signature compared in constant time, secrets kept out of HTML and logs", () => {
  assert.ok(WOOCOMMERCE_PLUGIN_PHP.includes("$expected = 'sha256=' . hash_hmac( 'sha256', $raw_body, $secret );"));
  assert.ok(WOOCOMMERCE_PLUGIN_PHP.includes("hash_equals( $expected,"));
  assert.ok(WOOCOMMERCE_PLUGIN_PHP.includes("public function generate_password_html( $key, $data ) {"), "password fields render empty");
  assert.ok(WOOCOMMERCE_PLUGIN_PHP.includes("Payvify_WC_Rules::redact( $message )"), "logs are redacted");
  assert.ok(WOOCOMMERCE_PLUGIN_PHP.includes("check_ajax_referer( self::AJAX_ACTION, 'nonce', false )"), "Test connection checks the nonce");
  assert.ok(WOOCOMMERCE_PLUGIN_PHP.includes("current_user_can( 'manage_woocommerce' )"), "and the capability");
  assert.ok(WOOCOMMERCE_PLUGIN_PHP.includes("'redirection' => 0,"), "API requests never follow redirects");
});

test("woocommerce module: invoice request matches the Payvify API contract", () => {
  const php = WOOCOMMERCE_PLUGIN_PHP;
  for (const needle of [
    "'user-agent'  => 'Payvify-WooCommerce/' . PAYVIFY_WC_VERSION,",
    "$args['headers']['X-Payvify-Key'] = $this->key;",
    "return $this->request( 'POST', '/api/v1/invoices', $payload, $timeout, true );",
    "public function create_invoice( array $payload, $timeout = 20 ) {",
    "'/api/v1/invoices/' . rawurlencode( (string) $invoice_id )",
    "'order_id'        => (string) $order->get_id(),",
    "'callback_url'    => $this->webhook_url(),",
    "'success_url'     => $this->get_return_url( $order ),",
    "'platform'         => 'woocommerce',",
    "$text = sprintf( 'Order #%s at %s',",
  ]) {
    assert.ok(php.includes(needle), needle);
  }
});

test("wordpress plugins: 201 and 200 create answers both accepted, checked against the order and shop, replacements named", () => {
  for (const [name, php] of [["woocommerce", WOOCOMMERCE_PLUGIN_PHP], ["edd", read(EDD_SOURCE)]] as const) {
    assert.ok(php.includes("in_array( (int) $result['status'], array( 200, 201 ), true )"), `${name}: 200 and 201`);
    assert.ok(php.includes("public static function created_invoice_mismatch( array $body, array $payload ) {"), `${name}: ownership check`);
    assert.ok(php.includes("foreach ( array( 'store_url', 'order_ref', 'platform' ) as $key ) {"), `${name}: shop fields compared`);
    assert.ok(php.includes("['metadata']['replaces_invoice'] = $previous;"), `${name}: a replacement names the old invoice`);
    assert.ok(php.includes("was already open for this order and is used again."), `${name}: no false "created" note`);
    assert.ok(php.includes("const REUSE_MARGIN_SECONDS = 120;"), `${name}: reuse margin`);
  }
});

test("woocommerce module: the hold-stock timer never cancels an order whose payment can still arrive", () => {
  const php = WOOCOMMERCE_PLUGIN_PHP;
  assert.ok(php.includes("add_filter( 'woocommerce_cancel_unpaid_order', array( __CLASS__, 'filter_cancel_unpaid_order' ), 20, 2 );"));
  assert.ok(php.includes("public static function invoice_holds_order( $status, $expires_at, $now ) {"));
  assert.ok(php.includes("$order->update_meta_data( '_payvify_auto_cancelled', time() );"), "an automatic cancellation is marked");
  assert.ok(php.includes("$order->update_status(\n\t\t\t\t\t\t\t\t'on-hold',"), "a confirming payment puts the order on hold");
  assert.ok(php.includes("if ( ! Payvify_WC_Plugin::was_cancelled_automatically( $order ) ) {"), "only an automatic cancellation is reversed by a late payment");
});

test("woocommerce module: WP-Cron status check every 10 minutes, cleared on deactivation", () => {
  const php = WOOCOMMERCE_PLUGIN_PHP;
  assert.ok(php.includes("'interval' => 600,"));
  assert.ok(php.includes("register_activation_hook( PAYVIFY_WC_FILE, array( __CLASS__, 'activate' ) );"));
  assert.ok(php.includes("wp_clear_scheduled_hook( self::CRON_HOOK );"));
  assert.ok(php.includes("const POLL_BATCH = 20;"));
  assert.ok(php.includes("const POLL_WINDOW_SECONDS = 172800;"), "48 hours");
});

test("woocommerce module: plain text only (no emoji, no test-network wording)", () => {
  for (const [name, src] of [["woocommerce", WOOCOMMERCE_PLUGIN_PHP], ["edd", read(EDD_SOURCE)]] as const) {
    assert.equal(EMOJI.test(src), false, `${name}: emoji`);
    assert.equal(/testnet|base[_ -]?sepolia|test tokens/i.test(src), false, `${name}: test-network wording`);
  }
});

test("the download route still serves the single PHP file as payvify-woocommerce.php", () => {
  const route = read("src/app/api/docs/woocommerce-plugin/route.ts");
  assert.ok(route.includes('import { WOOCOMMERCE_PLUGIN_PHP } from "@/lib/woocommerce-plugin";'));
  assert.ok(route.includes('filename="payvify-woocommerce.php"'));
});

test("easy digital downloads plugin: version, gateway hooks, listener and the 22 pairs", () => {
  const php = read(EDD_SOURCE);
  assert.match(php, /\n \* Version:\s+1\.0\.0\n/);
  assert.equal(JSON.parse(read("plugins/easy-digital-downloads/plugin.json")).version, "1.0.0");
  for (const needle of [
    "add_filter( 'edd_payment_gateways', array( __CLASS__, 'register_gateway' ) );",
    "add_filter( 'edd_settings_sections_gateways', array( __CLASS__, 'settings_section' ) );",
    "add_filter( 'edd_settings_gateways', array( __CLASS__, 'settings' ) );",
    "add_action( 'edd_gateway_' . Payvify_EDD_Rules::GATEWAY_ID, array( __CLASS__, 'process_purchase' ) );",
    "const LISTENER      = 'payvify';",
    "edd_update_order_status( $order_id, 'complete' );",
    "edd_set_payment_transaction_id( $order_id, $tx, (float) $order->total );",
    "edd_build_order( $payment_data ) : edd_insert_payment( $payment_data );",
    "hash_equals( $expected, strtolower( trim( $header ) ) );",
    "'user-agent'  => 'Payvify-EasyDigitalDownloads/' . PAYVIFY_EDD_VERSION,",
  ]) {
    assert.ok(php.includes(needle), needle);
  }
  for (const rail of MAINNET_RAILS) assert.match(php, pairPattern(rail.key), `${rail.key} missing`);
});
