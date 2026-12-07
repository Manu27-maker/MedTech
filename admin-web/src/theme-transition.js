// Theme switch transition: the incoming palette spreads out from the corner
// nearest the theme button and sweeps over the old one instead of snapping.
//
// The shape is always a circle growing from the tapped control. The engine
// differs by device: the Android WebView cannot swipe a GPU snapshot of the
// page at a steady frame rate, so it swaps the palette at once and opens the
// circle through a masked wall painted with the theme being left. Browsers
// that animate a View Transition clip smoothly keep that snapshot instead.

const WIPE_EASING = 'cubic-bezier(0.22, 0.61, 0.36, 1)';
let overlay = null;
let root = null;
let depth = 0;

export const THEME_WIPE_CLASS = 'theme-wipe';
export const THEME_TRANSITION_CLASS = 'theme-transition';

/**
 * Engine used for the spread:
 * - 'scripted' on the Android WebView (no GPU snapshot to animate);
 * - 'view'        where the View Transitions API exists;
 * - 'overlay'     elsewhere.
 */
export function transitionEngine() {
  if (isAndroidWebView()) return 'scripted';
  if (typeof globalThis.document.startViewTransition === 'function') return 'view';
  return 'overlay';
}

function isAndroidWebView() {
  const scope = globalThis.window;
  const ua = (scope && scope.navigator && scope.navigator.userAgent) || '';
  if (/; wv\)/.test(ua)) return true;
  return /Android/.test(ua) && !/Chrome\/\d+\.\d+\.\d+\.\d+ Mobile Safari/.test(ua);
}

export function supportsViewTransition() {
  return typeof globalThis.document.startViewTransition === 'function';
}

export function prefersReducedMotion() {
  const scope = globalThis.window;
  return Boolean(scope && scope.matchMedia && scope.matchMedia('(prefers-reduced-motion: reduce)').matches);
}

export function setRoot(next) {
  if (next && next.nodeType === 1) {
    root = next;
  }
  return getRoot();
}

export function getRoot() {
  return root || globalThis.document.documentElement;
}

/**
 * Point the wipe starts from: the centre of `origin` when it is visible,
 * otherwise the bottom-right corner (where the theme button lives).
 *
 * @param {{left: number, top: number, width: number, height: number} | null} rect
 * @param {{width: number, height: number}} viewport
 * @returns {{x: number, y: number}}
 */
export function cornerOrigin(rect, viewport) {
  const size = viewport || { width: 1024, height: 768 };
  if (rect && (rect.width || rect.height)) {
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  }
  return { x: size.width - 40, y: size.height - 40 };
}

/**
 * Radius that is guaranteed to cover the whole viewport from `origin`.
 *
 * @param {{x: number, y: number}} origin
 * @param {{width: number, height: number}} viewport
 * @returns {number}
 */
export function spreadRadius(origin, viewport) {
  const size = viewport || { width: 1024, height: 768 };
  const dx = Math.max(origin.x, size.width - origin.x);
  const dy = Math.max(origin.y, size.height - origin.y);
  return Math.ceil(Math.hypot(dx, dy)) + 24;
}

/**
 * Direction of an expanding circular `clip-path`, as a CSS value.
 *
 * @param {{x: number, y: number}} origin
 * @param {number} radius
 * @returns {string}
 */
export function wipeClipPath(origin, radius) {
  return `circle(${Math.max(0, Math.round(radius))}px at ${Math.round(origin.x)}px ${Math.round(origin.y)}px)`;
}

// Snapshot of the page backdrop, resolved while the old theme is still on the
// root, so the sweep starts from the look the user is leaving.
function bodyBackdrop() {
  const scope = globalThis.window;
  const body = globalThis.document && globalThis.document.body;
  if (!scope || !body || typeof scope.getComputedStyle !== 'function') {
    return { image: '', color: '' };
  }
  const style = scope.getComputedStyle(body);
  return {
    image: style.backgroundImage,
    color: style.backgroundColor,
    repeat: style.backgroundRepeat,
    size: style.backgroundSize,
    position: style.backgroundPosition,
  };
}

// Reads a --bg-* token from the themed root. Tokens are declared on <html>, so
// they have to be resolved there rather than on the node being painted.
function paletteColor(name) {
  const scope = globalThis.window;
  if (!scope || typeof scope.getComputedStyle !== 'function' || !globalThis.document) return '';
  const value = scope
    .getComputedStyle(globalThis.document.documentElement)
    .getPropertyValue(`--bg-${name}`)
    .trim();
  return value || '';
}

function viewportSize() {
  const scope = globalThis.window || {};
  return {
    width: scope.innerWidth || (scope.document && scope.document.documentElement.clientWidth) || 1024,
    height: scope.innerHeight || (scope.document && scope.document.documentElement.clientHeight) || 768,
  };
}

function raf(callback) {
  if (typeof globalThis.requestAnimationFrame === 'function') {
    globalThis.requestAnimationFrame(callback);
  } else {
    setTimeout(callback, 16);
  }
}

function clearOverlay() {
  if (overlay && overlay.parentNode) {
    overlay.parentNode.removeChild(overlay);
  }
  overlay = null;
}

function installOverlay(container) {
  clearOverlay();
  const view = viewportSize();
  const node = container.ownerDocument.createElement('div');
  // Pinned to the viewport explicitly: fixed offsets against <html> are not
  // reliable across WebViews that lay the page out differently.
  node.style.position = 'fixed';
  node.style.inset = '0';
  node.style.width = `${view.width}px`;
  node.style.height = `${view.height}px`;
  node.style.zIndex = '2147483000';
  // The palette lives in the inline background: an overlay attached to <body>
  // does not inherit the tokens declared on <html>.
  node.style.background = paletteColor('app');
  node.className = THEME_WIPE_CLASS;
  node.setAttribute('aria-hidden', 'true');
  node.setAttribute('data-theme', container.getAttribute('data-theme') || 'light');
  container.ownerDocument.body.appendChild(node);
  overlay = node;
  return node;
}

function animateOverlay(node, options) {
  const { origin, radius, duration } = options;
  node.style.clipPath = wipeClipPath(origin, 0);
  const finish = () => {
    if (overlay === node) clearOverlay();
  };
  const keyframes = [
    { clipPath: wipeClipPath(origin, 0) },
    { clipPath: wipeClipPath(origin, radius) },
  ];
  const settings = { duration, easing: 'cubic-bezier(0.22, 0.61, 0.36, 1)', fill: 'forwards' };
  if (typeof node.animate !== 'function') {
    setTimeout(finish, duration + 40);
    return;
  }
  const animation = node.animate(keyframes, settings);
  if (!animation) {
    setTimeout(finish, duration + 40);
    return;
  }
  if (animation.finished && typeof animation.finished.then === 'function') {
    animation.finished.then(finish).catch(finish);
  } else {
    setTimeout(finish, duration + 40);
  }
}

// Mobile path: the palette swaps at once, then a wall of the old palette is
// punched open by a circle. The wall is masked by a radial gradient whose
// radius is a registered custom property, so the sweep is interpolated by the
// browser instead of by a JS loop competing with the theme repaint.
function runScripted(options) {
  const container = getRoot();
  const doc = globalThis.document;
  const { swap, origin, radius, duration } = options;
  const node = installOverlay(container);
  const oldColor = node.style.background;
  const oldBackdrop = bodyBackdrop();
  // The wall colour moves onto the masked child; the parent stays transparent so
  // the hole shows the live page beneath it.
  node.style.background = 'transparent';
  swap();
  const mask = doc.createElement('div');
  mask.className = 'theme-wipe-mask';
  mask.style.position = 'absolute';
  mask.style.left = '0';
  mask.style.top = '0';
  mask.style.width = '100%';
  mask.style.height = '100%';
  // Reuse the old page backdrop (not just the flat colour) so the wall reads as
  // the previous screen flattening away rather than a blank panel.
  if (oldBackdrop.image && oldBackdrop.image !== 'none') {
    mask.style.backgroundImage = oldBackdrop.image;
    mask.style.backgroundRepeat = oldBackdrop.repeat;
    mask.style.backgroundSize = oldBackdrop.size;
    mask.style.backgroundPosition = oldBackdrop.position;
    mask.style.backgroundColor = oldBackdrop.color;
  } else {
    mask.style.background = oldColor;
  }
  mask.style.setProperty('--wipe-x', `${Math.round(origin.x)}px`);
  mask.style.setProperty('--wipe-y', `${Math.round(origin.y)}px`);
  mask.style.setProperty('--wipe-r', '0px');
  node.appendChild(mask);
  const finish = () => {
    if (overlay === node) clearOverlay();
  };
  // A custom property only interpolates once it is registered, so make sure
  // --wipe-r is known before the transition starts.
  if (typeof CSS === 'object' && typeof CSS.registerProperty === 'function') {
    try {
      CSS.registerProperty({ name: '--wipe-r', syntax: '<length>', inherits: false, initialValue: '0px' });
    } catch {
      // Already registered by an earlier call: keep going.
    }
  }
  // Close the hole for one layout pass, then let CSS open it on its own clock.
  mask.getBoundingClientRect();
  mask.style.transition = `--wipe-r ${duration}ms ${WIPE_EASING}`;
  mask.style.setProperty('--wipe-r', `${Math.round(radius)}px`);
  setTimeout(finish, duration + 120);
}

/**
 * Swap the palette so the incoming theme spreads from the corner.
 *
 * @param {{
 *   swap: () => void,
 *   origin?: Element | null,
 *   viewport?: {width: number, height: number},
 *   duration?: number,
 * }} options
 */
export function revealThemeFrom(options) {
  const swap = options && options.swap;
  if (typeof swap !== 'function') return;
  const container = getRoot();
  const view = (options && options.viewport) || {
    width: (globalThis.window && globalThis.window.innerWidth) || 1024,
    height: (globalThis.window && globalThis.window.innerHeight) || 768,
  };
  const rect = options && options.origin && typeof options.origin.getBoundingClientRect === 'function'
    ? options.origin.getBoundingClientRect()
    : null;
  const origin = cornerOrigin(rect, view);
  const radius = spreadRadius(origin, view);
  // Slightly longer when the page repaints every frame: the scripted path also
  // spends a few frames before the first mask update.
  const duration = Number((options && options.duration) || (transitionEngine() === 'scripted' ? 480 : 400));

  if (prefersReducedMotion() || depth > 0) {
    swap();
    return;
  }

  const engine = transitionEngine();

  if (engine === 'scripted') {
    runScripted({ swap, origin, radius, duration });
    return;
  }

  if (engine === 'view') {
    depth += 1;
    // The transition rules are scoped to this class, so ordinary navigations
    // never pick up the cross-fade that comes with a named root view.
    container.classList && container.classList.add(THEME_TRANSITION_CLASS);
    const clipPath = wipeClipPath(origin, radius);
    const transition = globalThis.document.startViewTransition(() => {
      depth -= 1;
      swap();
    });
    // The old snapshot is the incoming pseudo-element, so growing the clip
    // reveals the new theme underneath it.
    transition.ready
      .then(() => {
        if (typeof globalThis.document.documentElement.animate === 'function') {
          globalThis.document.documentElement.animate(
            { clipPath: [wipeClipPath(origin, 0), clipPath] },
            { duration, easing: 'cubic-bezier(0.22, 0.61, 0.36, 1)', pseudoElement: '::view-transition-new(root)' },
          );
        }
      })
      .catch(() => {});
    const cleanup = () => {
      depth = Math.max(0, depth - 1);
      if (container.classList) container.classList.remove(THEME_TRANSITION_CLASS);
    };
    transition.finished.then(cleanup).catch(() => {
      depth = 0;
      if (container.classList) container.classList.remove(THEME_TRANSITION_CLASS);
    });
    return;
  }

  const node = installOverlay(container);
  // Keep the old palette on screen for one frame so the wipe starts from a
  // fully painted overlay rather than a flash of the new theme.
  raf(() => {
    swap();
    animateOverlay(node, { origin, radius, duration });
  });
}

export function resetThemeTransition() {
  depth = 0;
  clearOverlay();
}
