/**
 * Shared, dependency-free helpers for the MedTech client bundles.
 *
 * This file is an ES module: consume it with `import` from a
 * `<script type="module">` block inside the WebView shell (or let a later
 * vendor build bundle it). It intentionally does not write to `globalThis`,
 * so it cannot shadow the legacy globals declared in medtech.html.
 */

const HTML_ESCAPES = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/**
 * Escape a value for safe interpolation into HTML text or quoted attributes.
 *
 * @param {unknown} value
 * @returns {string} `''` for null/undefined, otherwise the trimmed, escaped text.
 */
export function escapeHtml(value) {
  if (value === null || value === undefined) {
    return '';
  }
  return String(value)
    .trim()
    .replace(/[&<>"']/g, (char) => HTML_ESCAPES[char]);
}

/**
 * Build a collision-resistant, URL/selector-safe identifier.
 *
 * @param {string} [prefix]
 * @returns {string} For example `pt-0f2a...`.
 */
export function newId(prefix = 'id') {
  const cryptoApi = globalThis.crypto;
  const suffix = typeof cryptoApi?.randomUUID === 'function'
    ? cryptoApi.randomUUID()
    : `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
  return `${prefix}-${suffix}`;
}

/**
 * Parse an integer from arbitrary input and clamp it into [min, max].
 * Non-numeric input yields `min`; floats are truncated toward zero.
 *
 * @param {unknown} value
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
export function clampInt(value, min, max) {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) {
    return min;
  }
  return Math.min(Math.max(parsed, min), max);
}

/**
 * Remove undefined values before handing an object to Firestore, which rejects
 * them with an invalid-argument error. Class instances (for example Firestore
 * timestamps or field values) are preserved by reference.
 *
 * @param {unknown} value
 * @returns {unknown}
 */
export function stripUndefined(value) {
  if (Array.isArray(value)) {
    return value.filter((item) => item !== undefined).map((item) => stripUndefined(item));
  }
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    const clean = {};
    for (const [key, item] of Object.entries(value)) {
      if (item !== undefined) {
        clean[key] = stripUndefined(item);
      }
    }
    return clean;
  }
  return value;
}
