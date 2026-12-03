// Runs synchronously in <head> so the saved palette is applied before first
// paint and never flashes the wrong theme. Keep this file dependency-free.
(function () {
    var preference = 'system';
    try {
        var stored = localStorage.getItem('medtech_theme');
        if (stored === 'light' || stored === 'dark' || stored === 'system') {
            preference = stored;
        }
    } catch (err) {
        // Storage unavailable: fall back to the system preference.
    }
    var dark = preference === 'dark';
    if (preference === 'system' && window.matchMedia) {
        dark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    }
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', dark ? '#04141A' : '#ECFEFF');
})();