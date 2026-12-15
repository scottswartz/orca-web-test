// Online/offline hint for CloudProgressDialog. navigator.onLine only says whether there's a network at all
// (not whether the internet or the server can be reached), so the dialog treats it as a hint.

export function isOnline() {
    return navigator.onLine;
}

// Tells the dialog (OnOnlineChanged) each time the browser goes online or offline, until stop() is called
export function watchOnline(dotNetRef) {
    const notify = () => dotNetRef.invokeMethodAsync('OnOnlineChanged', navigator.onLine);
    window.addEventListener('online', notify);
    window.addEventListener('offline', notify);
    return {
        stop() {
            window.removeEventListener('online', notify);
            window.removeEventListener('offline', notify);
        }
    };
}
