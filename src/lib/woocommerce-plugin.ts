export const WOOCOMMERCE_PLUGIN_PHP = `<?php
/**
 * Plugin Name: Payvify Non-Custodial Crypto Payment Gateway for WooCommerce
 * Plugin URI: https://payvify.io/docs/woocommerce
 * Description: Accept non-custodial USDC and USDT payments on Base, Polygon, Arbitrum One, and BNB Smart Chain with 0.5% atomic smart contract settlement and HMAC-SHA256 verified webhooks.
 * Version: 1.0.0
 * Author: Payvify Engineering
 * Author URI: https://payvify.io
 * License: MIT
 * Requires Plugins: woocommerce
 * WC requires at least: 7.0
 * WC tested up to: 9.5
 */

if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

add_action( 'plugins_loaded', 'payvify_init_wc_gateway', 11 );

function payvify_init_wc_gateway() {
    if ( ! class_exists( 'WC_Payment_Gateway' ) ) {
        return;
    }

    class WC_Gateway_Payvify extends WC_Payment_Gateway {

        public string $api_base_url;
        public string $api_key;
        public string $webhook_secret;
        public string $default_network;
        public string $default_currency;

        public function __construct() {
            $this->id                 = 'payvify_crypto';
            $this->has_fields         = true;
            $this->method_title       = 'Payvify Crypto Gateway (USDC / USDT)';
            $this->method_description = 'Non-custodial stablecoin checkout via Payvify.io. Funds settle directly to your wallet via atomic smart contract routing.';

            $this->supports = array( 'products' );

            $this->init_form_fields();
            $this->init_settings();

            $this->title            = $this->get_option( 'title', 'Pay with USDC / USDT (Instant L2 Crypto)' );
            $this->description      = $this->get_option( 'description', 'Pay securely with USDC or USDT on Base, Polygon, Arbitrum, or BNB Chain. Zero signup required.' );
            $this->enabled          = $this->get_option( 'enabled', 'yes' );
            $this->api_base_url     = rtrim( $this->get_option( 'api_base_url', 'http://localhost:3000' ), '/' );
            $this->api_key          = trim( $this->get_option( 'api_key', '' ) );
            $this->webhook_secret   = trim( $this->get_option( 'webhook_secret', '' ) );
            $this->default_network  = $this->get_option( 'default_network', 'base' );
            $this->default_currency = $this->get_option( 'default_currency', 'USDC' );

            add_action( 'woocommerce_update_options_payment_gateways_' . $this->id, array( $this, 'process_admin_options' ) );
            add_action( 'woocommerce_api_wc_payvify_gateway', array( $this, 'handle_webhook' ) );
        }

        public function init_form_fields() {
            $webhook_url = WC()->api_request_url( 'wc_payvify_gateway' );

            $this->form_fields = array(
                'enabled'          => array(
                    'title'   => 'Enable / Disable',
                    'type'    => 'checkbox',
                    'label'   => 'Enable Payvify Non-Custodial Stablecoin Gateway',
                    'default' => 'yes',
                ),
                'title'            => array(
                    'title'       => 'Checkout Title',
                    'type'        => 'text',
                    'description' => 'Payment method title shown to customers at checkout.',
                    'default'     => 'USDC / USDT Stablecoin (Instant Layer-2)',
                    'desc_tip'    => true,
                ),
                'description'      => array(
                    'title'       => 'Checkout Description',
                    'type'        => 'textarea',
                    'default'     => 'Instant non-custodial checkout on Base, Polygon, Arbitrum, or BNB Smart Chain.',
                ),
                'api_base_url'     => array(
                    'title'       => 'Payvify Gateway URL',
                    'type'        => 'text',
                    'description' => 'Use http://localhost:3000 for local deployment or https://payvify.io for production.',
                    'default'     => 'http://localhost:3000',
                ),
                'api_key'          => array(
                    'title'       => 'Merchant Store API Key',
                    'type'        => 'password',
                    'description' => 'Starts with pvf_live_... Generated in your Payvify Merchant Dashboard.',
                    'default'     => '',
                ),
                'webhook_secret'   => array(
                    'title'       => 'Webhook HMAC Secret',
                    'type'        => 'password',
                    'description' => 'Starts with whsec_... Used to verify X-Payvify-Signature on callback URL: ' . esc_html( $webhook_url ),
                    'default'     => '',
                ),
                'default_network'  => array(
                    'title'   => 'Default Settlement Network',
                    'type'    => 'select',
                    'default' => 'base',
                    'options' => array(
                        'base'         => 'Base Mainnet',
                        'polygon'      => 'Polygon Mainnet',
                        'arbitrum'     => 'Arbitrum One',
                        'bsc'          => 'BNB Smart Chain (BSC)',
                        'base_sepolia' => 'Base Sepolia Testnet',
                    ),
                ),
                'default_currency' => array(
                    'title'   => 'Default Stablecoin',
                    'type'    => 'select',
                    'default' => 'USDC',
                    'options' => array(
                        'USDC' => 'USDC (USD Coin)',
                        'USDT' => 'USDT (Tether USD)',
                    ),
                ),
            );
        }

        public function payment_fields() {
            if ( $this->description ) {
                echo '<p>' . esc_html( $this->description ) . '</p>';
            }
            ?>
            <fieldset id="wc-<?php echo esc_attr( $this->id ); ?>-form" class="wc-payment-form" style="background:transparent;border:0;padding:8px 0;">
                <p class="form-row form-row-first">
                    <label for="payvify_network">Network</label>
                    <select name="payvify_network" id="payvify_network" class="select">
                        <option value="base" <?php selected( $this->default_network, 'base' ); ?>>Base Mainnet (~$0.004 gas)</option>
                        <option value="arbitrum" <?php selected( $this->default_network, 'arbitrum' ); ?>>Arbitrum One (~$0.01 gas)</option>
                        <option value="polygon" <?php selected( $this->default_network, 'polygon' ); ?>>Polygon Mainnet (~$0.008 gas)</option>
                        <option value="bsc" <?php selected( $this->default_network, 'bsc' ); ?>>BNB Smart Chain (BSC)</option>
                        <option value="base_sepolia" <?php selected( $this->default_network, 'base_sepolia' ); ?>>Base Sepolia (Testnet)</option>
                    </select>
                </p>
                <p class="form-row form-row-last">
                    <label for="payvify_currency">Stablecoin</label>
                    <select name="payvify_currency" id="payvify_currency" class="select">
                        <option value="USDC" <?php selected( $this->default_currency, 'USDC' ); ?>>USDC</option>
                        <option value="USDT" <?php selected( $this->default_currency, 'USDT' ); ?>>USDT</option>
                    </select>
                </p>
                <div class="clear"></div>
            </fieldset>
            <?php
        }

        public function process_payment( $order_id ) {
            $order = wc_get_order( $order_id );
            if ( ! $order ) {
                wc_add_notice( 'Order initialization failed.', 'error' );
                return array( 'result' => 'fail' );
            }

            $selected_network  = isset( $_POST['payvify_network'] ) ? sanitize_text_field( wp_unslash( $_POST['payvify_network'] ) ) : $this->default_network;
            $selected_currency = isset( $_POST['payvify_currency'] ) ? sanitize_text_field( wp_unslash( $_POST['payvify_currency'] ) ) : $this->default_currency;

            $allowed_networks   = array( 'base', 'polygon', 'arbitrum', 'bsc', 'base_sepolia' );
            $allowed_currencies = array( 'USDC', 'USDT' );

            if ( ! in_array( $selected_network, $allowed_networks, true ) ) {
                $selected_network = $this->default_network;
            }
            if ( ! in_array( $selected_currency, $allowed_currencies, true ) ) {
                $selected_currency = $this->default_currency;
            }

            $payload = array(
                'amount'       => round( (float) $order->get_total(), 2 ),
                'currency'     => $selected_currency,
                'network'      => $selected_network,
                'order_id'     => (string) $order->get_id(),
                'callback_url' => WC()->api_request_url( 'wc_payvify_gateway' ),
                'success_url'  => $this->get_return_url( $order ),
                'metadata'     => array(
                    'wc_order_key' => $order->get_order_key(),
                    'store_url'    => home_url(),
                ),
            );

            $response = wp_remote_post(
                $this->api_base_url . '/api/v1/invoices',
                array(
                    'timeout' => 20,
                    'headers' => array(
                        'Content-Type'  => 'application/json',
                        'X-Payvify-Key' => $this->api_key,
                    ),
                    'body'    => wp_json_encode( $payload ),
                )
            );

            if ( is_wp_error( $response ) ) {
                wc_add_notice( 'Payment gateway connection error: ' . $response->get_error_message(), 'error' );
                return array( 'result' => 'fail' );
            }

            $status_code = wp_remote_retrieve_response_code( $response );
            $body        = json_decode( wp_remote_retrieve_body( $response ), true );

            if ( $status_code < 200 || $status_code >= 300 || empty( $body['payment_url'] ) || empty( $body['invoice_id'] ) ) {
                $err_msg = isset( $body['error'] ) ? sanitize_text_field( $body['error'] ) : 'Unable to create Payvify invoice.';
                wc_add_notice( $err_msg, 'error' );
                return array( 'result' => 'fail' );
            }

            $order->update_meta_data( '_payvify_invoice_id', sanitize_text_field( $body['invoice_id'] ) );
            $order->update_status( 'pending', 'Awaiting Payvify stablecoin payment (' . $body['invoice_id'] . ').' );
            $order->save();

            WC()->cart->empty_cart();

            return array(
                'result'   => 'success',
                'redirect' => esc_url_raw( $body['payment_url'] ),
            );
        }

        public function handle_webhook() {
            $raw_body  = file_get_contents( 'php://input' );
            $signature = isset( $_SERVER['HTTP_X_PAYVIFY_SIGNATURE'] )
                ? sanitize_text_field( wp_unslash( $_SERVER['HTTP_X_PAYVIFY_SIGNATURE'] ) )
                : '';

            if ( empty( $raw_body ) || empty( $signature ) || empty( $this->webhook_secret ) ) {
                status_header( 401 );
                exit( 'Missing signature or secret' );
            }

            $expected_sig = 'sha256=' . hash_hmac( 'sha256', $raw_body, $this->webhook_secret );

            if ( ! hash_equals( $expected_sig, $signature ) ) {
                status_header( 401 );
                exit( 'Invalid HMAC-SHA256 signature' );
            }

            $data = json_decode( $raw_body, true );
            if ( ! is_array( $data ) ) {
                status_header( 400 );
                exit( 'Malformed JSON' );
            }

            if ( ( $data['status'] ?? '' ) !== 'paid' ) {
                status_header( 200 );
                exit( 'Non-final invoice status acknowledged' );
            }

            $order_id = absint( $data['order_id'] ?? 0 );
            $order    = wc_get_order( $order_id );

            if ( ! $order ) {
                status_header( 404 );
                exit( 'Order not found' );
            }

            if ( $order->is_paid() ) {
                status_header( 200 );
                exit( 'Order already settled' );
            }

            $stored_invoice_id = (string) $order->get_meta( '_payvify_invoice_id' );
            $event_invoice_id  = sanitize_text_field( $data['invoice_id'] ?? '' );

            if ( $stored_invoice_id !== $event_invoice_id ) {
                status_header( 400 );
                exit( 'Invoice binding mismatch' );
            }

            $event_order_key = sanitize_text_field( $data['metadata']['wc_order_key'] ?? '' );
            if ( ! empty( $event_order_key ) && $order->get_order_key() !== $event_order_key ) {
                status_header( 400 );
                exit( 'Order key verification failed' );
            }

            $tx_hash  = sanitize_text_field( $data['tx_hash'] ?? '' );
            $network  = sanitize_text_field( $data['network'] ?? '' );
            $currency = sanitize_text_field( $data['currency'] ?? '' );
            $amount   = sanitize_text_field( $data['pay_amount'] ?? '' );

            $order->update_meta_data( '_payvify_tx_hash', $tx_hash );
            $order->update_meta_data( '_payvify_network', $network );
            $order->add_order_note(
                sprintf(
                    'Payvify non-custodial payment settled: %s %s on %s. TxHash: %s',
                    $amount,
                    $currency,
                    $network,
                    $tx_hash
                )
            );
            $order->payment_complete( $tx_hash );
            $order->save();

            status_header( 200 );
            exit( 'Webhook verified and order marked paid' );
        }
    }

    add_filter( 'woocommerce_payment_gateways', function( $methods ) {
        $methods[] = 'WC_Gateway_Payvify';
        return $methods;
    } );
}
`;
