// JSON request/response bridge between the bundled WebView page and native code.
//
// Native side: WebViewCompat.addWebMessageListener injects `MedTechNativeBridge`
// (or `MedTechLegacy` on WebViews without WebMessageListener). Both expose
// `postMessage(string)`. The modern listener also exposes `onmessage`; the legacy
// JavascriptInterface is pushed to through `window.MedTechBridgeEvents.dispatch`.
//
// Protocol:
//   request  { id, action, payload }
//   response { id, ok, data, error }
//   event    { event, payload }

export const DEFAULT_TIMEOUT_MS = 10000;

export function createBridge(transport) {
    const pending = new Map();
    const listeners = new Map();
    let nextId = 0;

    function receive(message) {
        let data = message;
        if (typeof data === 'string') {
            try {
                data = JSON.parse(data);
            } catch (err) {
                return;
            }
        }
        if (!data || typeof data !== 'object') return;

        if (typeof data.event === 'string') {
            const handlers = listeners.get(data.event);
            if (!handlers) return;
            for (const handler of Array.from(handlers)) {
                try {
                    handler(data.payload);
                } catch (err) {
                    console.error('Bridge event handler failed:', err);
                }
            }
            return;
        }

        if (typeof data.id !== 'string' && typeof data.id !== 'number') return;
        const id = String(data.id);
        const entry = pending.get(id);
        if (!entry) return;
        pending.delete(id);
        clearTimeout(entry.timer);

        if (data.ok) {
            entry.resolve(data.data === undefined ? {} : data.data);
        } else {
            const error = typeof data.error === 'string' && data.error
                ? data.error
                : 'Bridge call failed';
            entry.reject(new Error(error));
        }
    }

    function call(action, payload = {}, timeoutMs = DEFAULT_TIMEOUT_MS) {
        return new Promise((resolve, reject) => {
            if (typeof action !== 'string' || !action) {
                reject(new Error('Bridge action name is required'));
                return;
            }
            const id = `${Date.now()}-${++nextId}`;
            const timer = setTimeout(() => {
                pending.delete(id);
                reject(new Error(`Bridge call "${action}" timeout after ${timeoutMs}ms`));
            }, timeoutMs);

            pending.set(id, { resolve, reject, timer });

            try {
                transport.send(JSON.stringify({ id, action, payload }));
            } catch (err) {
                pending.delete(id);
                clearTimeout(timer);
                reject(err);
            }
        });
    }

    function on(event, handler) {
        if (typeof event !== 'string' || !event || typeof handler !== 'function') {
            return () => {};
        }
        if (!listeners.has(event)) listeners.set(event, new Set());
        listeners.get(event).add(handler);
        return () => {
            const handlers = listeners.get(event);
            if (!handlers) return;
            handlers.delete(handler);
            if (handlers.size === 0) listeners.delete(event);
        };
    }

    return { call, on, receive };
}

let nativeTransportKind = null;

function resolveTransport() {
    if (typeof window === 'undefined') return null;

    const modern = window.MedTechNativeBridge ||
        (window.MedTechBridge && typeof window.MedTechBridge.postMessage === 'function'
            ? window.MedTechBridge
            : null);
    if (modern && typeof modern.postMessage === 'function') {
        return {
            kind: 'webmessage',
            send: (raw) => modern.postMessage(raw),
            start: (receive) => {
                modern.onmessage = (event) => receive(event.data);
            },
        };
    }

    const legacy = window.MedTechLegacy;
    if (legacy && typeof legacy.postMessage === 'function') {
        return {
            kind: 'legacy',
            send: (raw) => legacy.postMessage(raw),
            start: () => {},
        };
    }

    return null;
}

export function createDefaultBridge() {
    const transport = resolveTransport();
    nativeTransportKind = transport ? transport.kind : null;

    const fallbackTransport = {
        send() {
            throw new Error('Native bridge unavailable (running outside the Android app)');
        },
        start() {},
    };
    const bridge = createBridge(transport || fallbackTransport);
    if (transport) transport.start(bridge.receive);

    if (typeof window !== 'undefined') {
        // Used by the legacy @JavascriptInterface fallback, which cannot push a
        // message to the page by itself. The modern listener uses onmessage.
        window.MedTechBridgeEvents = { dispatch: (raw) => bridge.receive(raw) };
        window.MedTechBridge = bridge;

        // Native emit() may fall back to WebViewCompat.postWebMessage when no
        // reply proxy exists yet. Only same-origin messages are accepted.
        window.addEventListener('message', (event) => {
            if (event.origin !== window.location.origin) return;
            if (typeof event.data === 'string' && event.data) bridge.receive(event.data);
        });
    }

    return bridge;
}

export function isBridgeTransportAvailable() {
    return nativeTransportKind !== null;
}

export const bridge = createDefaultBridge();
