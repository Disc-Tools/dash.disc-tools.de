const PREMIUM_SALES_PAUSED = true;
const PREMIUM_SALES_PAUSED_MESSAGE = 'Premium purchases are temporarily unavailable. We are working on bringing this service back online as soon as possible.';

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
    if (PREMIUM_SALES_PAUSED) {
        showPurchaseMessage(PREMIUM_SALES_PAUSED_MESSAGE, true);
        return;
    }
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

const giftDialog = document.getElementById('gift-dialog');
const giftRecipientInput = document.getElementById('gift-recipient-id');
const giftCheckButton = document.getElementById('gift-check-user');
const giftCheckStatus = document.getElementById('gift-check-status');
const giftCheckList = document.getElementById('gift-check-list');
const giftRecipientName = document.getElementById('gift-recipient-name');
const giftBanNotice = document.getElementById('gift-ban-notice');
const giftContinueButton = document.getElementById('gift-dialog-continue');
let giftBuyerId = null;
let verifiedRecipientId = null;
let resolveGiftDialog = null;

function setGiftCheckStatus(message, isError = false) {
    giftCheckStatus.textContent = message;
    giftCheckStatus.dataset.error = String(isError);
}

function resetGiftChecks() {
    verifiedRecipientId = null;
    giftRecipientName.hidden = true;
    giftRecipientName.textContent = '';
    giftCheckList.hidden = true;
    giftBanNotice.hidden = true;
    giftContinueButton.disabled = true;
    setGiftCheckStatus('');
    for (const row of giftCheckList.querySelectorAll('.gift-check-row')) {
        row.dataset.state = 'pending';
        row.querySelector('.gift-check-spinner').hidden = true;
        row.querySelector('.gift-check-value').textContent = 'Not checked';
    }
}

function openGiftDialog(buyerId) {
    resetGiftChecks();
    giftBuyerId = buyerId;
    giftRecipientInput.value = '';
    giftDialog.showModal();
    giftRecipientInput.focus();
    return new Promise(resolve => { resolveGiftDialog = resolve; });
}

function finishGiftDialog(selection = null) {
    const resolve = resolveGiftDialog;
    resolveGiftDialog = null;
    if (giftDialog.open) giftDialog.close();
    if (resolve) resolve(selection);
}

function setGiftCheckLoading(id) {
    const row = document.getElementById(id);
    row.dataset.state = 'pending';
    row.querySelector('.gift-check-spinner').hidden = false;
    row.querySelector('.gift-check-value').textContent = '';
}

function setGiftCheckResult(id, value, isGoodState = value) {
    const row = document.getElementById(id);
    row.dataset.state = isGoodState ? 'pass' : 'fail';
    row.querySelector('.gift-check-spinner').hidden = true;
    row.querySelector('.gift-check-value').textContent = value ? 'Yes' : 'No';
}

giftCheckButton.addEventListener('click', async () => {
    const recipientId = giftRecipientInput.value.trim();
    resetGiftChecks();
    if (!/^\d{17,20}$/.test(recipientId)) {
        setGiftCheckStatus('Enter a valid Discord User ID (17–20 digits).', true);
        giftRecipientInput.focus();
        return;
    }
    if (recipientId === giftBuyerId) {
        setGiftCheckStatus('You cannot gift Premium to yourself. Choose another user.', true);
        giftRecipientInput.focus();
        return;
    }

    giftCheckButton.disabled = true;
    giftCheckButton.textContent = 'Checking…';
    giftRecipientInput.disabled = true;
    setGiftCheckStatus('Looking up Discord user…');
    try {
        const identityResponse = await fetch(`/api/premium/lookup-user/${encodeURIComponent(recipientId)}`, {
            credentials: 'include',
            cache: 'no-store',
            signal: AbortSignal.timeout(12000)
        });
        const recipient = await identityResponse.json();
        if (!identityResponse.ok) throw new Error(recipient.error || 'Could not find this user. Please try again.');

        const displayName = recipient.globalName || recipient.username || recipientId;
        giftRecipientName.textContent = `${displayName} (${recipientId})`;
        giftRecipientName.hidden = false;
        giftCheckList.hidden = false;

        const checks = [
            { type: 'premium', row: 'gift-check-premium', key: 'hasPremium', label: 'Checking Premium status…' },
            { type: 'banned', row: 'gift-check-banned', key: 'isBanned', label: 'Checking ban status…' },
            { type: 'guild', row: 'gift-check-guild', key: 'inGuild', label: 'Checking server membership…' }
        ];
        let isBanned = false;
        let currentCheckRow = null;
        for (const check of checks) {
            currentCheckRow = check.row;
            setGiftCheckStatus(check.label);
            setGiftCheckLoading(check.row);
            await new Promise(resolve => setTimeout(resolve, 220));
            const response = await fetch(`/api/premium/gift-recipient-check/${encodeURIComponent(recipientId)}/${check.type}`, {
                credentials: 'include',
                cache: 'no-store',
                signal: AbortSignal.timeout(12000)
            });
            const result = await response.json();
            if (!response.ok) throw new Error(result.error || 'Could not complete a recipient check. Please try again.');
            if (typeof result[check.key] !== 'boolean') throw new Error('The recipient check returned an invalid result. Please try again.');
            const value = result[check.key];
            setGiftCheckResult(check.row, value, check.type === 'banned' ? !value : value);
            if (check.type === 'banned') isBanned = value;
            currentCheckRow = null;
            await new Promise(resolve => setTimeout(resolve, 320));
        }

        if (isBanned) {
            giftBanNotice.hidden = false;
            setGiftCheckStatus('This recipient cannot receive a Premium gift.', true);
            return;
        }

        verifiedRecipientId = recipientId;
        giftContinueButton.disabled = false;
        setGiftCheckStatus('Checks complete. Premium status and server membership do not restrict gifting.');
    } catch (error) {
        const failedRow = currentCheckRow && document.getElementById(currentCheckRow);
        if (failedRow) {
            failedRow.dataset.state = 'fail';
            failedRow.querySelector('.gift-check-spinner').hidden = true;
            failedRow.querySelector('.gift-check-value').textContent = 'Unavailable';
        }
        setGiftCheckStatus(error.message || 'Could not check this user. Please try again.', true);
    } finally {
        giftCheckButton.disabled = false;
        giftCheckButton.textContent = 'Check user';
        giftRecipientInput.disabled = false;
    }
});

giftRecipientInput.addEventListener('input', resetGiftChecks);
document.getElementById('gift-dialog-close').addEventListener('click', () => finishGiftDialog());
document.getElementById('gift-dialog-cancel').addEventListener('click', () => finishGiftDialog());
giftDialog.addEventListener('click', event => {
    if (event.target === giftDialog) finishGiftDialog();
});
giftDialog.addEventListener('close', () => {
    if (resolveGiftDialog) finishGiftDialog();
});
giftContinueButton.addEventListener('click', () => {
    if (!verifiedRecipientId) return;
    finishGiftDialog({ recipientId: verifiedRecipientId });
});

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
        const selection = await openGiftDialog(user.id);
        if (!selection) return null;
        return {
            recipientId: selection.recipientId,
            successUrl: new URL('/premium/success?gift=1', window.location.origin).href
        };
    });
});
