function showPurchaseMessage(message, isError = false) {
    const status = document.getElementById('premium-purchase-status');
    status.textContent = message;
    status.dataset.error = String(isError);
    status.hidden = false;
}

const premiumButtons = [
    { id: 'premium-subscribe', loggedIn: 'Subscribe', loggedOut: 'Log in & Subscribe' },
    { id: 'premium-one-time', loggedIn: 'Buy one month', loggedOut: 'Log in & Buy one month' },
    { id: 'premium-gift', loggedIn: 'Gift Premium', loggedOut: 'Log in & Gift Premium' }
];
let premiumLoggedIn = null;

function goToPremiumLogin() {
    showPurchaseMessage('Redirecting to Discord login\u2026');
    window.location.assign('https://dash.disc-tools.de/api/auth/login?return=dashboard-premium');
}

async function refreshPremiumButtonLabels() {
    try {
        const response = await dashboardSession('/api/auth/me');
        if (!response.ok) return;
        const profile = await response.json();
        premiumLoggedIn = Boolean(profile.authenticated && profile.user);
        for (const { id, loggedIn, loggedOut } of premiumButtons) {
            const button = document.getElementById(id);
            if (button && !button.disabled) button.textContent = premiumLoggedIn ? loggedIn : loggedOut;
        }
    } catch {
        // Keep the default labels; clicking still verifies the session first.
    }
}
refreshPremiumButtonLabels();

async function getPurchaseUser() {
    const response = await dashboardSession('/api/auth/me');
    if (!response.ok) throw new Error('Could not verify your Discord account. Please try again.');
    const profile = await response.json();
    if (!profile.authenticated || !profile.user) {
        premiumLoggedIn = false;
        goToPremiumLogin();
        return null;
    }
    return profile.user;
}

async function createCheckout(button, endpoint, payload) {
    button.disabled = true;
    const originalText = button.textContent;
    button.textContent = 'Opening secure checkout…';
    showPurchaseMessage('Connecting to secure Stripe checkout…');

    try {
        const response = await fetch(endpoint, {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        const result = await response.json();
        if (!response.ok || !result.url) {
            throw new Error(result.error || 'Could not start checkout. Please try again.');
        }
        window.location.assign(result.url);
    } catch (error) {
        showPurchaseMessage(error.message || 'Could not start checkout. Please try again.', true);
        button.disabled = false;
        button.textContent = originalText;
    }
}

async function startPurchase(button, endpoint, makePayload) {
    if (premiumLoggedIn === false) {
        goToPremiumLogin();
        return;
    }
    button.disabled = true;
    try {
        const user = await getPurchaseUser();
        if (!user) {
            button.disabled = false;
            return;
        }
        const extra = await makePayload(user);
        if (!extra) {
            button.disabled = false;
            return;
        }
        await createCheckout(button, endpoint, {
            userId: user.id,
            buyerId: user.id,
            successUrl: new URL('/premium/success', window.location.origin).href,
            cancelUrl: window.location.href,
            waiverAccepted: true,
            ...extra
        });
    } catch (error) {
        showPurchaseMessage(error.message || 'Could not start checkout. Please try again.', true);
        button.disabled = false;
    }
}

document.getElementById('premium-subscribe')?.addEventListener('click', event => {
    startPurchase(event.currentTarget, '/api/premium/create-checkout-session', async () => ({}));
});

document.getElementById('premium-one-time')?.addEventListener('click', event => {
    startPurchase(event.currentTarget, '/api/premium/create-one-time-session', async () => ({
        successUrl: new URL('/premium/success?onetime=1', window.location.origin).href
    }));
});

document.getElementById('premium-gift')?.addEventListener('click', event => {
    startPurchase(event.currentTarget, '/api/premium/create-gift-checkout-session', async user => {
        const recipientId = window.prompt('Enter the recipient’s Discord User ID (17–20 digits):');
        if (recipientId === null) return null;
        const id = recipientId.trim();
        if (!/^\d{17,20}$/.test(id)) throw new Error('Enter a valid Discord User ID (17–20 digits).');
        if (id === user.id) throw new Error('You cannot gift Premium to yourself. Choose another user.');

        const lookup = await fetch(`/api/premium/lookup-user/${encodeURIComponent(id)}`, {
            credentials: 'include',
            cache: 'no-store'
        });
        if (!lookup.ok) throw new Error('User not found. Check the Discord User ID and try again.');
        const recipient = await lookup.json();
        const name = recipient.globalName || recipient.username || id;
        if (!window.confirm(`Send one month of Premium to ${name} (${id})?`)) return null;
        return { recipientId: id, successUrl: new URL('/premium/success?gift=1', window.location.origin).href };
    });
});
