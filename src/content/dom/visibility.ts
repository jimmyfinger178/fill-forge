// Structural visibility checks. Never reads user-entered values.
import { nextAncestorElement } from '../guards';

export function computedStyleOf(el: Element): CSSStyleDeclaration | null {
  const view = el.ownerDocument.defaultView;
  if (!view) return null;
  try {
    return view.getComputedStyle(el);
  } catch {
    return null;
  }
}

/**
 * True when the element (or an ancestor) is not perceivable by the user:
 * `hidden`, `display:none`, `visibility:hidden`, `aria-hidden="true"`.
 */
export function isHiddenForUser(el: Element): boolean {
  const inputType = el.tagName === 'INPUT' ? (el.getAttribute('type') ?? 'text').toLowerCase() : '';
  if (inputType === 'hidden') return true;

  const maybeCheckVisibility = (el as unknown as { checkVisibility?: (options?: Record<string, boolean>) => boolean }).checkVisibility;
  if (typeof maybeCheckVisibility === 'function') {
    try {
      const visible = maybeCheckVisibility.call(el, {
        checkOpacity: false,
        checkVisibilityCSS: true,
        opacityProperty: false,
        visibilityProperty: true,
        contentVisibilityAuto: false,
      });
      return !visible;
    } catch {
      // Fall through to manual checks.
    }
  }

  let node: Element | null = el;
  while (node) {
    if (node.hasAttribute('hidden')) return true;
    if (node.getAttribute('aria-hidden') === 'true') return true;
    const style = computedStyleOf(node);
    if (style && (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse')) return true;
    node = nextAncestorElement(node);
  }
  return false;
}

export function isElementVisible(el: Element): boolean {
  return !isHiddenForUser(el);
}
