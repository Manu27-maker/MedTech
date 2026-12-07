// Theme switch transition: the incoming palette spreads out from the corner
// nearest the theme button and sweeps over the old one instead of snapping.
//
// Primary path is the View Transitions API: the browser snapshots the page,
// we swap the palette, and the old snapshot is clipped away by a circle that
// grows from the origin. Browsers without it (Android WebView before Chromium
// 111) use a scripted overlay that keeps the old palette until the circle
// finishes, so the effect looks the same on both paths.

let overlay = null;
let root = null;
let depth = 0;

export const THEME_WIPE_CLASS = 'theme-wipe';
export const THEME_TRANSITION_CLASS = 'theme-transition';

export function supportsViewTransition(scope) {
  const target = scope || globalThis.document;
  return typeof document.startViewTransition === 'function';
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

function clearOverlay() {
  if (overlay && overlay.parentNode) {
    overlay.parentNode.removeChild(overlay);
  }
  overlay = null;
}

function installOverlay(container) {
  clearOverlay();
  const node = container.ownerDocument.createElement('div');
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
  const duration = Number((options && options.duration) || 560);

  if (prefersReducedMotion() || depth > 0) {
    swap();
    return;
  }

  if (supportsViewTransition()) {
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
  requestAnimationFrame(() => {
    swap();
    animateOverlay(node, { origin, radius, duration });
  });
}

export function resetThemeTransition() {
  depth = 0;
  clearOverlay();
}
