/**
 * Delegated UI actions.
 *
 * Inline `onclick` / `oninput` / `onsubmit` attributes are not allowed anywhere
 * in the WebView shell (they would also stop working now that `app.js` is an ES
 * module, because module top-level functions are not globals). Instead every
 * interactive element declares a named action plus its arguments as data
 * attributes, and this module dispatches those actions to a registry:
 *
 *   <button data-action="show-screen" data-screen="dashboard">Back</button>
 *   <input data-input-action="render-admin-camps">
 *   <form data-submit-action="add-member">
 *
 * The file is a dependency-free ES module and does not touch `document` at
 * import time, so it can be imported (and unit tested) outside a browser.
 */

/** Event type -> the data attribute that names the action. */
const ACTION_ATTRIBUTES = {
  click: 'action',
  change: 'changeAction',
  input: 'inputAction',
  keypress: 'keyAction',
  submit: 'submitAction',
};

/** Attribute selectors used for event delegation, derived from the map above. */
const EVENT_SELECTORS = {
  click: '[data-action]',
  change: '[data-change-action]',
  input: '[data-input-action]',
  keypress: '[data-key-action]',
  submit: '[data-submit-action]',
};

/** @type {Map<string, (dataset: Record<string, string>, event: Event) => void>} */
const handlers = new Map();

/**
 * Flatten a `DOMStringMap` (or any plain object) into a plain string map.
 *
 * `deepEqual`-friendly and free of prototype weirdness, so tests can assert on
 * it directly.
 *
 * @param {DOMStringMap | Record<string, unknown> | null | undefined} dataset
 * @returns {Record<string, string>}
 */
export function parseActionDataset(dataset) {
  const parsed = {};
  if (!dataset) {
    return parsed;
  }
  for (const key of Object.keys(dataset)) {
    const value = dataset[key];
    if (value === undefined || value === null) {
      continue;
    }
    parsed[key] = String(value);
  }
  return parsed;
}

/**
 * Add named action handlers. Later registrations replace earlier ones, so a
 * caller can register, or override, groups of actions at any time.
 *
 * @param {Record<string, (dataset: Record<string, string>, event: Event) => void>} actions
 */
export function registerActions(actions) {
  for (const [name, handler] of Object.entries(actions || {})) {
    if (typeof handler === 'function') {
      handlers.set(name, handler);
    }
  }
}

/**
 * Look up and run one action.
 *
 * Errors are not swallowed: an action that throws should surface as a normal
 * uncaught error in the console so it can be debugged.
 *
 * @param {string} action
 * @param {Record<string, string>} [dataset]
 * @param {Event} [event]
 * @returns {boolean} `true` when a handler ran.
 */
export function dispatchAction(action, dataset, event) {
  const name = action || null;
  if (!name) {
    return false;
  }
  const handler = handlers.get(name);
  if (!handler) {
    console.warn('[ui] No handler registered for action:', name);
    return false;
  }
  handler(dataset || {}, event);
  return true;
}

/**
 * Resolve the action name carried by an element for a given event type.
 *
 * @param {Element} element
 * @param {string} eventType
 * @returns {string | undefined}
 */
function actionNameFrom(element, eventType) {
  const key = ACTION_ATTRIBUTES[eventType];
  if (!key) {
    return undefined;
  }
  return element.dataset ? element.dataset[key] : undefined;
}

function handleDelegatedEvent(eventType) {
  return (event) => {
    const target = event.target;
    if (!target || typeof target.closest !== 'function') {
      return;
    }
    const element = target.closest(EVENT_SELECTORS[eventType]);
    if (!element) {
      return;
    }
    const dataset = parseActionDataset(element.dataset);
    const action = dataset[ACTION_ATTRIBUTES[eventType]];
    if (!action) {
      return;
    }
    dispatchAction(action, dataset, event);
  };
}

/**
 * Attach the single delegated listener per event type. Safe to call once from
 * the app entry point; it is not run at import time so tests stay DOM-free.
 *
 * @param {Document | HTMLElement} [root]
 * @returns {() => void} a teardown function (used by tests/hot reload)
 */
export function installActionDelegation(root) {
  const container = root || globalThis.document;
  if (!container || typeof container.addEventListener !== 'function') {
    return () => {};
  }
  const listeners = Object.keys(EVENT_SELECTORS).map((eventType) => {
    const listener = handleDelegatedEvent(eventType);
    container.addEventListener(eventType, listener);
    return [eventType, listener];
  });
  return () => {
    for (const [eventType, listener] of listeners) {
      container.removeEventListener(eventType, listener);
    }
  };
}

export { ACTION_ATTRIBUTES };
