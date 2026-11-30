/**
 * Payvify crypto payments for Magento 2.
 * Copyright (c) 2026 Payvify. MIT License, see LICENSE.txt.
 *
 * The Payvify payment method at checkout. Placing the order does not send the
 * customer to the success page: afterPlaceOrder sends them to /payvify/redirect,
 * which creates the Payvify invoice and opens the Payvify payment page.
 */
define([
    'Magento_Checkout/js/view/payment/default',
    'Magento_Checkout/js/model/full-screen-loader',
    'mage/url'
], function (Component, fullScreenLoader, url) {
    'use strict';

    return Component.extend({
        defaults: {
            template: 'Payvify_Payment/payment/payvify'
        },

        /** Magento's own redirect to the success page is replaced by afterPlaceOrder. */
        redirectAfterPlaceOrder: false,

        /**
         * @returns {Object}
         */
        getPayvifyConfig: function () {
            var payment = window.checkoutConfig && window.checkoutConfig.payment;

            return (payment && payment.payvify) || {};
        },

        /**
         * Plain text; the template shows it with a text binding.
         *
         * @returns {String}
         */
        getDescription: function () {
            return this.getPayvifyConfig().description || '';
        },

        /**
         * Sends the customer to the page that creates the invoice and opens the Payvify payment page.
         */
        afterPlaceOrder: function () {
            var target = this.getPayvifyConfig().redirectUrl || url.build('payvify/redirect');

            fullScreenLoader.startLoader();
            window.location.replace(target);
        }
    });
});
