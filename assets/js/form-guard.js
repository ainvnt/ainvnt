// Basic bot protection for the forms that send email through EmailJS.
// Runs before each page's own submit handler and stops the submission when:
//   1. the hidden "honeypot" field has been filled in (people never see it), or
//   2. the form is submitted sooner after page load than a person could manage.
// These checks run in the browser, so they stop simple form-filling bots only.
//
// For stronger protection, turn on the CAPTCHA:
//   1. Put the reCAPTCHA v2 ("I'm not a robot") SITE key in RECAPTCHA_SITE_KEY.
//   2. Publish the site, then enable reCAPTCHA verification for each template in
//      the EmailJS dashboard, using the SECRET key. Never put that key here.

(function() {
    'use strict';

    const FORM_IDS = ['contact-form', 'index-contact-form'];
    const HONEYPOT_NAME = 'hp_check';
    const MIN_FILL_TIME_MS = 3000;
    const RECAPTCHA_SITE_KEY = ''; // Empty = CAPTCHA off
    const loadedAt = performance.now();
    const captchaWidgets = {}; // form id -> reCAPTCHA widget id

    // Passed to emailjs.init() on each page. EmailJS drops its default storage when
    // init() is given options without one, which silently disables limitRate, so
    // storageProvider has to be set here.
    window.EMAILJS_GUARD_OPTIONS = {
        blockHeadless: true,
        limitRate: { id: 'ainvnt-forms', throttle: 10000 },
        storageProvider: {
            get: async function(key) {
                try { return localStorage.getItem(key); } catch (e) { return null; }
            },
            set: async function(key, value) {
                try { localStorage.setItem(key, value); } catch (e) { /* storage unavailable */ }
            },
            remove: async function(key) {
                try { localStorage.removeItem(key); } catch (e) { /* storage unavailable */ }
            }
        }
    };

    function addHoneypot(form) {
        const wrapper = document.createElement('div');
        wrapper.setAttribute('aria-hidden', 'true');
        wrapper.style.cssText = 'position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden;';

        const input = document.createElement('input');
        input.type = 'text';
        input.name = HONEYPOT_NAME;
        input.tabIndex = -1;
        input.autocomplete = 'off';

        wrapper.appendChild(input);
        form.appendChild(wrapper);
    }

    function getCaptchaToken(formId) {
        return formId in captchaWidgets ? window.grecaptcha.getResponse(captchaWidgets[formId]) : '';
    }

    function setUpCaptcha() {
        const forms = FORM_IDS.map(function(id) { return document.getElementById(id); }).filter(Boolean);
        if (!forms.length) return;

        window.onFormCaptchaReady = function() {
            forms.forEach(function(form) {
                const box = document.createElement('div');
                form.insertBefore(box, form.querySelector('[type="submit"]'));
                captchaWidgets[form.id] = window.grecaptcha.render(box, {
                    sitekey: RECAPTCHA_SITE_KEY,
                    size: box.clientWidth < 304 ? 'compact' : 'normal'
                });
            });
        };
        const script = document.createElement('script');
        script.src = 'https://www.google.com/recaptcha/api.js?onload=onFormCaptchaReady&render=explicit';
        script.async = true;
        document.head.appendChild(script);

        // A token works once, so ask for a new one after every send attempt.
        function resetAfter(promise) {
            function reset() {
                Object.keys(captchaWidgets).forEach(function(id) {
                    window.grecaptcha.reset(captchaWidgets[id]);
                });
            }
            promise.then(reset, reset);
            return promise;
        }

        // sendForm() picks the token up from the form; send() needs it added.
        const originalSend = window.emailjs.send;
        const originalSendForm = window.emailjs.sendForm;
        window.emailjs.send = function(serviceID, templateID, params, options) {
            const token = forms.map(function(form) { return getCaptchaToken(form.id); }).find(Boolean) || '';
            const withToken = Object.assign({}, params, { 'g-recaptcha-response': token });
            return resetAfter(originalSend(serviceID, templateID, withToken, options));
        };
        window.emailjs.sendForm = function(serviceID, templateID, form, options) {
            return resetAfter(originalSendForm(serviceID, templateID, form, options));
        };
    }

    function showBlockedMessage(form, message) {
        const box = form.querySelector('[id$="form-messages"]');
        if (!box) return;
        box.style.display = 'block';
        box.style.background = '#FEE2E2';
        box.style.color = '#991B1B';
        box.style.border = '1px solid #EF4444';
        box.textContent = message;
    }

    document.addEventListener('DOMContentLoaded', function() {
        FORM_IDS.forEach(function(id) {
            const form = document.getElementById(id);
            if (form) addHoneypot(form);
        });
        if (RECAPTCHA_SITE_KEY && window.emailjs) setUpCaptcha();
    });

    // Capturing on the document guarantees this runs before the form's handler.
    document.addEventListener('submit', function(event) {
        const form = event.target;
        if (FORM_IDS.indexOf(form.id) === -1) return;

        const honeypot = form.querySelector('[name="' + HONEYPOT_NAME + '"]');
        let message = '';
        if (honeypot && honeypot.value) {
            message = 'Your message could not be sent. Please email us directly at ainvnt@outlook.com.';
        } else if (performance.now() - loadedAt < MIN_FILL_TIME_MS) {
            message = 'That was very quick! Please wait a few seconds and press Send again.';
        } else if (RECAPTCHA_SITE_KEY && !(form.id in captchaWidgets)) {
            message = 'The CAPTCHA has not loaded. Please try again shortly, or email us at ainvnt@outlook.com.';
        } else if (RECAPTCHA_SITE_KEY && !getCaptchaToken(form.id)) {
            message = 'Please tick "I\'m not a robot" before sending.';
        }

        if (message) {
            event.preventDefault();
            event.stopImmediatePropagation();
            showBlockedMessage(form, message);
        }
    }, true);
})();
