// Guard predicates: CAPTCHA containers, disabled/readonly/aria states, submit-like clicks.
// These functions only inspect structural attributes and roles.

const CAPTCHA_MARKERS = ['captcha', 'recaptcha', 'hcaptcha', 'turnstile'];

export function hasCaptchaMarker(value: string | null): boolean {
  if (!value) return false;
  const lower = value.toLowerCase();
  return CAPTCHA_MARKERS.some((marker) => lower.includes(marker));
}

function hasCaptchaAttributes(el: Element): boolean {
  if (el.hasAttribute('data-sitekey')) return true;
  if (hasCaptchaMarker(el.getAttribute('id'))) return true;
  if (hasCaptchaMarker(el.getAttribute('class'))) return true;
  if (hasCaptchaMarker(el.getAttribute('name'))) return true;
  return false;
}

export function hasCaptchaClass(el: Element): boolean {
  return hasCaptchaMarker(el.getAttribute('class'));
}

/** True when the element itself is a CAPTCHA widget/container (by attributes, id or class). */
export function isCaptchaContainer(el: Element): boolean {
  if (el.hasAttribute('data-sitekey')) return true;
  return hasCaptchaAttributes(el);
}

/** Walks ancestors (including shadow hosts) looking for CAPTCHA markers. */
export function isInsideCaptcha(el: Element): boolean {
  let node: Element | null = el;
  while (node) {
    if (hasCaptchaAttributes(node)) return true;
    node = nextAncestorElement(node);
  }
  return false;
}

/** Checks whether an iframe element itself is a CAPTCHA widget. */
export function isCaptchaFrame(iframe: Element): boolean {
  if (hasCaptchaMarker(iframe.getAttribute('src'))) return true;
  if (hasCaptchaMarker(iframe.getAttribute('title'))) return true;
  if (hasCaptchaMarker(iframe.getAttribute('id'))) return true;
  if (hasCaptchaMarker(iframe.getAttribute('class'))) return true;
  if (hasCaptchaMarker(iframe.getAttribute('name'))) return true;
  return isInsideCaptcha(iframe);
}

/** Parent element, crossing shadow boundaries via the host. */
export function nextAncestorElement(el: Element): Element | null {
  if (el.parentElement) return el.parentElement;
  const root = el.getRootNode();
  const host = (root as ShadowRoot).host;
  return host && typeof (host as Element).tagName === 'string' ? (host as Element) : null;
}

export function isDisabled(el: Element): boolean {
  if (el.getAttribute('aria-disabled') === 'true') return true;
  if ((el as unknown as { disabled?: unknown }).disabled === true) return true;

  // A fieldset[disabled] disables its descendants except those in its first legend.
  let node: Element | null = nextAncestorElement(el);
  while (node) {
    if (node.tagName === 'FIELDSET' && node.hasAttribute('disabled')) {
      let firstLegend: Element | null = null;
      for (const child of Array.from(node.children)) {
        if (child.tagName === 'LEGEND') {
          firstLegend = child;
          break;
        }
      }
      if (!firstLegend || !firstLegend.contains(el)) return true;
    }
    node = nextAncestorElement(node);
  }
  return false;
}

export function isReadonly(el: Element): boolean {
  if (el.getAttribute('aria-readonly') === 'true') return true;
  return (el as unknown as { readOnly?: unknown }).readOnly === true;
}
