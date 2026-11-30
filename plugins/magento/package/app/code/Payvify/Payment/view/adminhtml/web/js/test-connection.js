/**
 * Payvify crypto payments for Magento 2.
 * Copyright (c) 2026 Payvify. MIT License, see LICENSE.txt.
 *
 * The "Test connection" button in Stores > Configuration > Sales > Payment
 * Methods > Payvify. Sends the key typed in the form (or nothing, so the saved
 * key is used) to the admin controller and shows its answer as text.
 */
define([
    'jquery'
], function ($) {
    'use strict';

    return function (config, element) {
        var button = $(element),
            result = $('#' + config.resultId);

        /**
         * @param {String} name
         * @returns {String|undefined}
         */
        function fieldValue(name) {
            var field = $('[name="' + name + '"]');

            return field.length ? field.val() : undefined;
        }

        /**
         * @param {String} text
         * @param {Boolean} ok
         */
        function show(text, ok) {
            result.text(text);
            result.css('color', ok ? '#185b00' : '#e22626');
        }

        button.on('click', function () {
            var data = {
                    form_key: window.FORM_KEY
                },
                key = fieldValue(config.keyField),
                base = fieldValue(config.baseField);

            if (typeof key === 'string') {
                data.api_key = key;
            }
            if (typeof base === 'string') {
                data.api_base = base;
            }
            button.prop('disabled', true);
            show(config.testingText, true);

            $.ajax({
                url: config.url,
                type: 'POST',
                dataType: 'json',
                data: data,
                showLoader: true
            }).done(function (response) {
                if (response && typeof response.message === 'string') {
                    show(response.message, response.ok === true);
                } else {
                    show(config.errorText, false);
                }
            }).fail(function () {
                show(config.errorText, false);
            }).always(function () {
                button.prop('disabled', false);
            });
        });
    };
});
