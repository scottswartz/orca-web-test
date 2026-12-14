// Sign-in for the web app with MSAL.js (lib/msal-browser). Called from WebSignInClient.
// A popup keeps the app and any open project as they are; tokens are kept in localStorage so a reload stays signed in
window.orcaSignIn = (() => {
    let app = null;
    let scopes = [];

    async function getApp(config) {
        if (app)
            return app;
        scopes = [config.scope];
        app = new msal.PublicClientApplication({
            auth: {
                clientId: config.clientId,
                authority: config.authority,
                // A blank page, so the app doesn't start up again inside the popup
                redirectUri: new URL("signin-done.html", document.baseURI).href
            },
            cache: { cacheLocation: "localStorage" }
        });
        await app.initialize();
        return app;
    }

    function toAccount(result) {
        const claims = result.idTokenClaims || result.account.idTokenClaims || {};
        return { email: claims.email || result.account.username, name: claims.name || result.account.name || null, identityProvider: claims.idp || null };
    }

    function currentAccount(a) {
        return a.getActiveAccount() || a.getAllAccounts()[0] || null;
    }

    return {
        // null when they close the popup. createAccount opens on the sign-up page
        async signIn(config, loginHint, domainHint, createAccount) {
            const a = await getApp(config);
            try {
                const result = await a.loginPopup({
                    scopes,
                    prompt: createAccount ? "create" : "select_account",
                    loginHint: loginHint || undefined,
                    extraQueryParameters: domainHint ? { domain_hint: domainHint } : undefined
                });
                a.setActiveAccount(result.account);
                return toAccount(result);
            }
            catch (e) {
                if (e && e.errorCode === "user_cancelled")
                    return null;
                throw new Error(e && e.message ? e.message : "Sign-in didn't work.");
            }
        },

        // From the cache, refreshing quietly if needed; null when they need to sign in again
        async signInSilent(config) {
            const a = await getApp(config);
            const account = currentAccount(a);
            if (!account)
                return null;
            try {
                const result = await a.acquireTokenSilent({ scopes, account });
                a.setActiveAccount(account);
                return { account: toAccount(result), accessToken: result.accessToken };
            }
            catch {
                return null;
            }
        },

        // Signs out here only; they stay signed in to Google or Microsoft in their browser
        async signOut(config) {
            const a = await getApp(config);
            const account = currentAccount(a);
            if (account)
                await a.clearCache({ account });
            a.setActiveAccount(null);
        }
    };
})();
