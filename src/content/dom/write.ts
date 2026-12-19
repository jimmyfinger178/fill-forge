// Write-only DOM adapter. Values are written through native property setters;
// the existing content of fields is never read. `el.value` is only ever assigned
// (write-only guarantee enforced by scripts/check-security.mjs). No HTML sinks are used.

type Setter = (this: object, value: unknown) => void;

function findNativeSetter(target: object, property: string): Setter | null {
  let proto: object | null = Object.getPrototypeOf(target) as object | null;
  while (proto) {
    const descriptor = Object.getOwnPropertyDescriptor(proto, property);
    if (descriptor && typeof descriptor.set === 'function') return descriptor.set as Setter;
    proto = Object.getPrototypeOf(proto) as object | null;
  }
  return null;
}

/** Dispatches synthetic events. Returns true when any handler called preventDefault(). */
export function dispatchFieldEvents(el: Element, types: readonly string[]): boolean {
  const view = el.ownerDocument.defaultView;
  const EventCtor = view?.Event ?? Event;
  let canceled = false;
  for (const type of types) {
    const event = new EventCtor(type, { bubbles: true, cancelable: true, composed: true });
    const notCanceled = el.dispatchEvent(event);
    if (!notCanceled) canceled = true;
  }
  return canceled;
}

export function focusElement(el: Element): void {
  const focus = (el as HTMLElement).focus;
  if (typeof focus !== 'function') return;
  try {
    focus.call(el, { preventScroll: true });
  } catch {
    try {
      focus.call(el);
    } catch {
      // Focusing is best-effort and never fails a fill.
    }
  }
}

export interface WriteResult {
  /** True when a page handler canceled input/change, so the outcome cannot be confirmed. */
  canceled: boolean;
}

/** Writes a generated value into an input/textarea through the native setter and fires input + change. */
export function writeInputValue(el: Element, value: string): WriteResult {
  const setter = findNativeSetter(el, 'value');
  if (!setter) throw new Error('Не найден способ записи значения для этого поля');
  focusElement(el);
  setter.call(el, value);
  return { canceled: dispatchFieldEvents(el, ['input', 'change']) };
}

/** Writes plain text into a contenteditable element (text only, never markup). */
export function writeContentEditableValue(el: Element, value: string): WriteResult {
  focusElement(el);
  el.textContent = value;
  return { canceled: dispatchFieldEvents(el, ['input', 'change']) };
}

/** Selects an option by index in a native <select> and fires input + change. */
export function selectOptionIndex(select: Element, index: number): WriteResult {
  focusElement(select);
  (select as HTMLSelectElement).selectedIndex = index;
  return { canceled: dispatchFieldEvents(select, ['input', 'change']) };
}

/** Reads the boolean checked state of a checkbox (never a text value). */
function isChecked(el: Element): boolean {
  return (el as HTMLInputElement).checked === true;
}

/**
 * Checks a checkbox through a real click (fires proper click/input/change events).
 * Never unchecks an already-checked box. Returns the resulting boolean state.
 */
export function checkCheckbox(el: Element): { canceled: boolean; checked: boolean } {
  focusElement(el);
  if (isChecked(el)) return { canceled: false, checked: true };
  const click = (el as HTMLInputElement).click;
  if (typeof click !== 'function') return { canceled: true, checked: false };
  click.call(el);
  const checked = isChecked(el);
  return { canceled: !checked, checked };
}

/**
 * Sets `checked` through the native setter and fires input + change.
 * Used for radio groups (no synthetic click on the page, page-level getters are not invoked).
 */
export function setCheckedNative(el: Element, checked: boolean): WriteResult {
  const setter = findNativeSetter(el, 'checked');
  if (!setter) throw new Error('Не найден способ записи состояния для этого элемента');
  focusElement(el);
  setter.call(el, checked);
  return { canceled: dispatchFieldEvents(el, ['input', 'change']) };
}
