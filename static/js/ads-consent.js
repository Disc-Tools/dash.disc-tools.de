(() => {
    const storageKey = 'disc-tools-dashboard-consent-v4';
    const publicPath = !/^\/(?:my-servers|manage|profile|verify|success)(?:\/|$)/.test(location.pathname);
    if (!publicPath) return;

    let consent;
    try {
        consent = JSON.parse(localStorage.getItem(storageKey));
    } catch {
        consent = null;
    }

    const panel = document.createElement('aside');
    panel.className = 'dashboard-consent';
    panel.setAttribute('aria-labelledby', 'dashboard-consent-title');
    panel.hidden = !!consent;
    panel.innerHTML = '<h2 id="dashboard-consent-title">Cookies, analytics &amp; advertising</h2>' +
        '<p>Essential storage keeps the dashboard working. With your permission, Umami measures visits and Google AdSense can show ads on public pages. Premium members do not see ads.</p>' +
        '<div class="dashboard-consent-actions"><button type="button" data-consent="all">Accept all</button><button type="button" data-consent="essential">Only essentials</button><button type="button" data-consent="select" aria-expanded="false">Select</button></div>' +
        '<div class="dashboard-consent-options" hidden><label><input type="checkbox" checked disabled> Essential storage (always active)</label><label><input type="checkbox" data-analytics-consent> Umami analytics</label><label><input type="checkbox" data-ad-consent> Google AdSense advertising</label><button type="button" data-consent="save">Save selection</button></div>' +
        '<a href="/legal/privacy-policy/">Privacy policy</a>';
    document.body.append(panel);

    const settings = document.createElement('button');
    settings.className = 'dashboard-cookie-settings';
    settings.type = 'button';
    settings.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path fill="currentColor" fill-rule="evenodd" d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM19.6 2.2a3.9 3.9 0 1 0 0 7.8 3.9 3.9 0 0 0 0-7.8ZM8.6 8.2a1.35 1.35 0 1 0 0 2.7 1.35 1.35 0 0 0 0-2.7ZM14.8 12.4a1.35 1.35 0 1 0 0 2.7 1.35 1.35 0 0 0 0-2.7ZM9.4 14.6a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4ZM15.6 17.2a1.05 1.05 0 1 0 0 2.1 1.05 1.05 0 0 0 0-2.1Z"/></svg>';
    settings.setAttribute('aria-label', 'Cookie settings');
    settings.title = 'Cookie settings';

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let panelOpen = !panel.hidden;
    let panelAnimation;
    function animatePanel(entering) {
        panelAnimation?.cancel();
        if (reducedMotion.matches || typeof panel.animate !== 'function') {
            panelAnimation = undefined;
            return undefined;
        }
        const hiddenFrame = { opacity: 0, transform: 'translateY(16px)' };
        const visibleFrame = { opacity: 1, transform: 'translateY(0)' };
        panelAnimation = panel.animate(
            entering ? [hiddenFrame, visibleFrame] : [visibleFrame, hiddenFrame],
            { duration: entering ? 300 : 240, easing: entering ? 'ease-out' : 'ease-in', fill: 'both' },
        );
        return panelAnimation;
    }
    function showPanel() {
        panelOpen = true;
        panel.hidden = false;
        settings.setAttribute('aria-expanded', 'true');
        animatePanel(true);
    }
    function hidePanel() {
        panelOpen = false;
        settings.setAttribute('aria-expanded', 'false');
        const exit = animatePanel(false);
        if (!exit) {
            panel.hidden = true;
            return;
        }
        exit.finished.then(() => {
            if (!panelOpen) panel.hidden = true;
        }).catch(() => {});
    }
    settings.setAttribute('aria-expanded', String(panelOpen));
    // Toggle closed without saving or changing the stored choice.
    settings.addEventListener('click', () => { if (panelOpen) hidePanel(); else showPanel(); });
    document.querySelector('#cookie-settings')?.addEventListener('click', showPanel);
    document.body.append(settings);
    if (panelOpen) animatePanel(true);

    const options = panel.querySelector('.dashboard-consent-options');
    const adToggle = panel.querySelector('[data-ad-consent]');
    const analyticsToggle = panel.querySelector('[data-analytics-consent]');
    const slots = [...document.querySelectorAll('.ad-slot')];
    let adsLoaded = false;
    let analyticsLoaded = false;
    let adStatus = null;

    function startAnalytics() {
        if (!consent?.analytics || analyticsLoaded) return;
        analyticsLoaded = true;
        const script = document.createElement('script');
        script.defer = true;
        script.src = 'https://umami.disc-tools.de/script.js';
        script.dataset.websiteId = '71c24f0f-5dfe-41b7-a2ba-0585cba7946c';
        document.head.append(script);
    }

    async function isNonPremium() {
        if (adStatus !== null) return adStatus;
        try {
            const authResponse = await fetch('/api/auth/me', { credentials: 'include', cache: 'no-store' });
            if (!authResponse.ok) return (adStatus = true);
            const auth = await authResponse.json();
            if (!auth?.user?.id) return (adStatus = true);
            const statusResponse = await fetch('/api/premium/status/' + encodeURIComponent(auth.user.id), { credentials: 'include', cache: 'no-store' });
            if (!statusResponse.ok) return (adStatus = false);
            adStatus = (await statusResponse.json()).premium !== true;
            return adStatus;
        } catch {
            return (adStatus = false);
        }
    }


    // Own-banner consent is already given before the script loads, but
    // Google's CMP rides on adsbygoogle.js and may still show its GDPR
    // message. Pushing units before that is answered burns them (AdSense
    // no-fills pre-consent and never retries the <ins>), so wait for the
    // TCF state to settle; if no CMP appears, own consent is enough.
    function pushSlots() {
        for (const slot of slots) {
            slot.hidden = false;
            try { (window.adsbygoogle = window.adsbygoogle || []).push({}); }
            catch { slot.hidden = true; }
        }
    }
    function pushWhenConsentReady() {
        if (!consent?.advertising) return;
        const started = Date.now();
        let sawMessage = false;
        let hiddenSince = 0;
        let done = false;
        const pushOnce = () => { if (!done) { done = true; setTimeout(pushSlots, 350); } };
        const tick = () => {
            if (done) return;
            const cmpPresent = typeof window.__tcfapi === 'function' || !!window.googlefc
                || !!document.querySelector('iframe[name="googlefcPresent"]');
            if (!cmpPresent) {
                if (Date.now() - started >= 3000) { pushOnce(); return; }
            } else if (typeof window.__tcfapi === 'function') {
                try {
                    window.__tcfapi('addEventListener', 2, (tcData, success) => {
                        if (!success || !tcData) return;
                        if (tcData.eventStatus === 'cmpuishown') sawMessage = true;
                        if (tcData.gdprApplies === false
                            || tcData.eventStatus === 'tcloaded'
                            || tcData.eventStatus === 'useractioncomplete') pushOnce();
                    });
                    window.__tcfapi('ping', 2, data => {
                        if (!data) return;
                        if (data.gdprApplies === false) pushOnce();
                        else if (data.displayStatus === 'visible') { sawMessage = true; hiddenSince = 0; }
                        else if (sawMessage && data.cmpLoaded && data.displayStatus === 'hidden') pushOnce();
                        else if (data.cmpLoaded && data.displayStatus === 'hidden') {
                            if (!hiddenSince) hiddenSince = Date.now();
                            else if (Date.now() - hiddenSince >= 5000) pushOnce();
                        }
                    });
                } catch { /* keep polling */ }
            }
            if (Date.now() - started > 120000) return;
            if (!done) setTimeout(tick, 1000);
        };
        tick();
    }

    async function startAds() {
        if (!consent?.advertising || !slots.length || adsLoaded || !(await isNonPremium()) || !consent?.advertising) return;
        adsLoaded = true;
        const script = document.createElement('script');
        script.async = true;
        script.crossOrigin = 'anonymous';
        script.src = 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-6223306610300371';
        script.addEventListener('load', pushWhenConsentReady, { once: true });
        script.addEventListener('error', () => { adsLoaded = false; }, { once: true });
        document.head.append(script);
    }

    function save(nextConsent) {
        const revokeLoadedScript = (analyticsLoaded && !nextConsent.analytics) || (adsLoaded && !nextConsent.advertising);
        consent = { essential: true, analytics: nextConsent.analytics, advertising: nextConsent.advertising };
        try { localStorage.setItem(storageKey, JSON.stringify(consent)); }
        catch { /* The preference still applies for this page view. */ }
        hidePanel();
        if (revokeLoadedScript) {
            location.reload();
            return;
        }
        startAnalytics();
        void startAds();
    }

    panel.addEventListener('click', event => {
        const button = event.target.closest('[data-consent]');
        if (!button) return;
        if (button.dataset.consent === 'select') {
            options.hidden = !options.hidden;
            button.setAttribute('aria-expanded', String(!options.hidden));
            adToggle.checked = consent?.advertising === true;
            analyticsToggle.checked = consent?.analytics === true;
        } else if (button.dataset.consent === 'save') {
            save({ analytics: analyticsToggle.checked, advertising: adToggle.checked });
        } else {
            const allow = button.dataset.consent === 'all';
            save({ analytics: allow, advertising: allow });
        }
    });

    document.querySelectorAll('.ad-slot').forEach(slot => { slot.hidden = true; });
    startAnalytics();
    void startAds();
})();
