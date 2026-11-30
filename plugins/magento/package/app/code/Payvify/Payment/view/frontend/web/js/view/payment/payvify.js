/**
 * Payvify crypto payments for Magento 2.
 * Copyright (c) 2026 Payvify. MIT License, see LICENSE.txt.
 *
 * Registers the Payvify method renderer with the checkout payment step.
 */
define([
    'uiComponent',
    'Magento_Checkout/js/model/payment/renderer-list'
], function (Component, rendererList) {
    'use strict';

    rendererList.push({
        type: 'payvify',
        component: 'Payvify_Payment/js/view/payment/method-renderer/payvify-method'
    });

    return Component.extend({});
});
