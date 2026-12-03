// Theme preference: "light" | "dark" | "system" (default).
// The choice is applied on <html data-theme> so CSS tokens switch instantly.
import { registerActions } from './ui.js';
import { bridge } from './bridge.js';

const THEME_KEY = 'medtech_theme';
const VALID = ['light', 'dark', 'system'];
const media = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

function readPreference() {
    let stored = null;
    try {
        stored = localStorage.getItem(THEME_KEY);
    } catch (err) {
        stored = null;
    }
    return VALID.includes(stored) ? stored : 'system';
}

let themePreference = readPreference();

function resolvedTheme(preference) {
    if (preference === 'light' || preference === 'dark') return preference;
    return media && media.matches ? 'dark' : 'light';
}

function syncControls() {
    const active = resolvedTheme(themePreference);
    document.querySelectorAll('[data-theme-mode]').forEach((button) => {
        button.setAttribute('aria-pressed', String(button.dataset.themeMode === themePreference));
    });
    document.querySelectorAll('.theme-toggle').forEach((button) => {
        const next = active === 'dark' ? 'light' : 'dark';
        button.setAttribute('aria-label', `Switch to ${next} theme`);
        button.setAttribute('title', `Switch to ${next} theme`);
        const use = button.querySelector('use');
        if (use) use.setAttribute('href', active === 'dark' ? '#i-sun' : '#i-moon');
    });
}

function applyTheme(preference, persist) {
    const next = VALID.includes(preference) ? preference : 'system';
    themePreference = next;
    const active = resolvedTheme(next);
    document.documentElement.setAttribute('data-theme', active);
    const meta = document.getElementById('themeColorMeta');
    if (meta) meta.setAttribute('content', active === 'dark' ? '#04141A' : '#ECFEFF');
    // Native system bars follow the palette; ignore when running in a plain browser.
    bridge.call('theme.apply', { dark: active === 'dark' }).catch(() => {});
    if (persist) {
        try {
            localStorage.setItem(THEME_KEY, next);
        } catch (err) {
            // Storage disabled: the theme still applies for this session.
        }
    }
    syncControls();
    return active;
}

function cycleTheme() {
    const active = resolvedTheme(themePreference);
    applyTheme(active === 'dark' ? 'light' : 'dark', true);
}

applyTheme(themePreference, false);

if (media && typeof media.addEventListener === 'function') {
    media.addEventListener('change', () => {
        if (themePreference === 'system') applyTheme('system', false);
    });
}

registerActions({
    'toggle-theme': () => cycleTheme(),
    'set-theme': ({ themeMode }) => applyTheme(themeMode, true),
});

window.MedTechTheme = {
    get preference() { return themePreference; },
    get resolved() { return resolvedTheme(themePreference); },
    set: (mode) => applyTheme(mode, true),
};
