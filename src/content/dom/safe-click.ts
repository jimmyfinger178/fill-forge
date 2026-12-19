// Safe clicking. FillForge never clicks native submit/reset controls, links or plain buttons.
// Only explicit custom-widget triggers (role=combobox / aria-haspopup) and listbox options
// (role=option/menuitem/treeitem) may be clicked.

const WIDGET_ROLES = new Set(['combobox', 'option', 'menuitem', 'menuitemradio', 'menuitemcheckbox', 'treeitem']);
const REFUSED_INPUT_TYPES = new Set(['submit', 'image', 'reset', 'button']);

function roleOf(el: Element): string {
  return (el.getAttribute('role') ?? '').toLowerCase();
}

function buttonType(el: Element): string {
  // Missing type on <button> inside a form means "submit".
  const raw = el.getAttribute('type');
  if (raw === null || raw.trim() === '') return el.closest('form') ? 'submit' : 'button';
  return raw.toLowerCase();
}

/** Returns a refusal reason, or null when clicking the element is allowed. */
export function clickRefusal(el: Element): string | null {
  let node: Element | null = el;
  let first = true;
  while (node) {
    const tag = node.tagName;
    if (tag === 'A') return 'ссылка';
    if (tag === 'BUTTON' || tag === 'AREA' || tag === 'SUMMARY') {
      const isWidgetButton = tag === 'BUTTON' && (WIDGET_ROLES.has(roleOf(node)) || node.hasAttribute('aria-haspopup') || node.hasAttribute('aria-expanded') || node.hasAttribute('aria-controls'));
      if (!isWidgetButton) return 'кнопка или элемент навигации';
    }
    const role = roleOf(node);
    const hasButtonRole = role === 'button' || role === 'link' || role === 'menuitem' && !WIDGET_ROLES.has(role);
    const hasWidgetRole = WIDGET_ROLES.has(role) || node.hasAttribute('aria-haspopup') || node.hasAttribute('aria-expanded') || node.hasAttribute('aria-controls');
    if (hasButtonRole && !hasWidgetRole) return 'элемент с ролью кнопки или ссылки';

    if (tag === 'INPUT') {
      const type = (node.getAttribute('type') ?? 'text').toLowerCase();
      if (REFUSED_INPUT_TYPES.has(type)) return 'кнопка формы';
    }
    if (tag === 'BUTTON') {
      const role = roleOf(node);
      const type = buttonType(node);
      if (type === 'submit' || type === 'reset') return 'кнопка отправки формы';
      const looksLikeWidget = WIDGET_ROLES.has(role) || node.hasAttribute('aria-haspopup') || node.hasAttribute('aria-expanded') || node.hasAttribute('aria-controls');
      if (!looksLikeWidget) return 'обычная кнопка';
      if (!first) return 'элемент внутри кнопки';
    }
    first = false;
    if (node.parentElement) {
      node = node.parentElement;
      continue;
    }
    const root: Node = node.getRootNode();
    const host = (root as ShadowRoot).host;
    node = host && typeof (host as Element).tagName === 'string' ? (host as Element) : null;
  }
  return null;
}

export function isClickRefused(el: Element): boolean {
  return clickRefusal(el) !== null;
}

/** Clicks a widget trigger or option. Throws for submit controls, links and plain buttons. */
export function safeClick(el: Element): void {
  const refusal = clickRefusal(el);
  if (refusal !== null) {
    throw new Error(`FillForge не нажимает такие элементы (${refusal})`);
  }
  const click = (el as HTMLElement).click;
  if (typeof click !== 'function') throw new Error('Элемент не поддерживает клик');
  click.call(el);
}
