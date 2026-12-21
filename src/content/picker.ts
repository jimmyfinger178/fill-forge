// On-page field picker: highlights a form field with an overlay frame, intercepts the
// click and shows a shadow-DOM panel to save a user rule for that field.
// All UI is built with createElement/textContent; values are read through FormData from
// the picker's own form, never through `.value` reads of page elements.
import type { CoreCatalog } from '../core/catalog';
import {
  RULE_LABEL_MAX_LENGTH,
  RULE_VALUE_MAX_LENGTH,
  sanitizeFieldRule,
  type FieldRule,
} from '../core/rules/model';
import { compactText } from '../shared/text';
import { REASON_TEXT } from '../shared/reasons.ru';
import { discoverFields } from './discover';
import type { Candidate } from './model';
import { COLORS, createPickerHost, styled } from './overlay';

export type SaveRuleResult = { ok: true } | { ok: false; message: string };

export interface PickerOptions {
  doc: Document;
  hostname: string;
  catalog: CoreCatalog;
  /** Persists the rule for the current domain. */
  saveRule: (rule: FieldRule) => Promise<SaveRuleResult>;
}

export interface PickerController {
  readonly host: HTMLElement;
  dispose(): void;
}

const FONT = '13px/1.45 system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif';
const MONO = '11.5px/1.4 ui-monospace, "Cascadia Mono", Consolas, monospace';
const TOAST_MS = 2400;

function selectorUnique(root: ParentNode, selector: string, el: Element): boolean {
  try {
    const found = root.querySelectorAll(selector);
    return found.length === 1 && found[0] === el;
  } catch {
    return false;
  }
}

function escapeAttr(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

/**
 * Builds a CSS selector that matches exactly the chosen element in its root: a unique
 * name attribute first, then a simple id, then a structural nth-of-type path.
 * Returns undefined when no reliable short selector can be produced.
 */
export function buildFieldSelector(el: Element): string | undefined {
  let root: ParentNode;
  try {
    root = el.getRootNode() as ParentNode;
  } catch {
    return undefined;
  }
  const tag = el.tagName.toLowerCase();
  if (tag !== 'input' && tag !== 'select' && tag !== 'textarea' && !el.hasAttribute('contenteditable')) return undefined;

  const name = el.getAttribute('name');
  if (name && name.length <= 80) {
    const byName = `${tag}[name="${escapeAttr(name)}"]`;
    if (selectorUnique(root, byName, el)) return byName;
  }

  const id = el.getAttribute('id');
  if (id && /^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(id)) {
    const byId = `#${id}`;
    if (selectorUnique(root, byId, el)) return byId;
  }

  const parts: string[] = [];
  let node: Element | null = el;
  let depth = 0;
  while (node && depth < 6) {
    const nodeTag = node.tagName.toLowerCase();
    if (nodeTag === 'html' || nodeTag === 'body') break;
    const parent: Element | null = node.parentElement;
    if (!parent) return undefined;
    let index = 1;
    let total = 0;
    for (const child of Array.from(parent.children)) {
      if (child.tagName === node.tagName) {
        total++;
        if (child === node) index = total;
      }
    }
    parts.unshift(total > 1 ? `${nodeTag}:nth-of-type(${index})` : nodeTag);
    const candidate = parts.join(' > ');
    if (selectorUnique(root, candidate, el)) {
      return candidate.length <= 200 ? candidate : undefined;
    }
    node = parent;
    depth++;
  }
  return undefined;
}

function rectUnion(elements: readonly Element[]): { left: number; top: number; right: number; bottom: number } | null {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  let any = false;
  for (const el of elements) {
    let rect: DOMRect;
    try {
      rect = el.getBoundingClientRect();
    } catch {
      continue;
    }
    if (rect.width <= 0 && rect.height <= 0) continue;
    any = true;
    left = Math.min(left, rect.left);
    top = Math.min(top, rect.top);
    right = Math.max(right, rect.right);
    bottom = Math.max(bottom, rect.bottom);
  }
  if (!any) return null;
  return { left, top, right, bottom };
}

/** Starts the picker. The caller receives a controller; the picker disposes itself on Esc/cancel. */
export function startFieldPicker(options: PickerOptions): PickerController {
  const { doc, catalog } = options;
  const { host, shadow } = createPickerHost(doc);

  const cleanups: (() => void)[] = [];
  const pickingCleanups: (() => void)[] = [];
  let toastTimer: ReturnType<typeof setTimeout> | null = null;
  let disposed = false;

  const listen = (target: EventTarget, type: string, handler: EventListener, capture = true): void => {
    target.addEventListener(type, handler, capture);
    cleanups.push(() => target.removeEventListener(type, handler, capture));
  };

  // ---- Highlight frame ----
  const highlight = styled(doc, 'div', {
    position: 'fixed', left: '0', top: '0', width: '0', height: '0', display: 'none',
    border: `2px solid ${COLORS.primaryBg}`, borderRadius: '4px', background: 'rgba(67, 56, 202, 0.10)',
    boxShadow: '0 0 0 2px rgba(255, 255, 255, 0.85)', pointerEvents: 'none', boxSizing: 'border-box', zIndex: '2147483647',
  });
  highlight.setAttribute('aria-hidden', 'true');
  shadow.append(highlight);

  let candidates: Candidate[] = [];
  let chosen: Candidate | null = null;

  const showHighlight = (target: Candidate | null): void => {
    const elements = target ? (target.members && target.members.length > 0 ? target.members : [target.element]) : [];
    const rect = rectUnion(elements);
    if (!rect) {
      highlight.style.display = 'none';
      return;
    }
    highlight.style.display = 'block';
    highlight.style.left = `${Math.round(rect.left)}px`;
    highlight.style.top = `${Math.round(rect.top)}px`;
    highlight.style.width = `${Math.max(0, Math.round(rect.right - rect.left))}px`;
    highlight.style.height = `${Math.max(0, Math.round(rect.bottom - rect.top))}px`;
  };

  // ---- Phase 1: hint bar ----
  const hint = styled(doc, 'div', {
    position: 'fixed', left: '50%', bottom: '18px', transform: 'translateX(-50%)', maxWidth: 'calc(100vw - 32px)',
    display: 'flex', alignItems: 'center', gap: '10px', padding: '9px 12px', borderRadius: '10px',
    background: COLORS.panelBg, color: COLORS.panelText, border: `2px solid ${COLORS.accent}`,
    boxShadow: '0 10px 28px rgba(0,0,0,0.28)', font: FONT, pointerEvents: 'auto', boxSizing: 'border-box',
  });
  hint.setAttribute('role', 'status');
  hint.setAttribute('aria-live', 'polite');
  const hintText = styled(doc, 'span', {}, 'Кликните по полю на странице, чтобы создать правило. Esc — отмена.');
  const hintCancel = styled(doc, 'button', {
    padding: '5px 10px', borderRadius: '8px', border: `1px solid ${COLORS.border}`, background: COLORS.secondaryBg,
    color: COLORS.secondaryText, font: FONT, fontWeight: '600', cursor: 'pointer', flex: '0 0 auto',
  }, 'Отмена');
  hintCancel.type = 'button';
  hint.append(hintText, hintCancel);
  shadow.append(hint);

  // ---- Phase 2: rule panel (created on demand) ----
  const panel = styled(doc, 'div', {
    position: 'fixed', left: '12px', top: '12px', width: '320px', maxWidth: 'calc(100vw - 24px)',
    maxHeight: 'calc(100vh - 24px)', overflowY: 'auto', display: 'none', flexDirection: 'column', gap: '8px',
    padding: '12px', borderRadius: '12px', background: COLORS.panelBg, color: COLORS.panelText,
    border: `2px solid ${COLORS.accent}`, boxShadow: '0 12px 32px rgba(0,0,0,0.30)', font: FONT,
    pointerEvents: 'auto', boxSizing: 'border-box', zIndex: '2147483647',
  });
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Dummy Deck: правило для поля');

  const panelTitle = styled(doc, 'div', { fontWeight: '700', fontSize: '14px' }, 'Правило для поля');
  const fieldName = styled(doc, 'div', { fontWeight: '600', overflowWrap: 'anywhere' }, '');
  const fieldKey = styled(doc, 'div', { font: MONO, color: COLORS.muted, overflowWrap: 'anywhere' }, '');

  const form = doc.createElement('form');
  form.setAttribute('novalidate', '');
  form.style.display = 'flex';
  form.style.flexDirection = 'column';
  form.style.gap = '8px';
  form.style.margin = '0';

  const labelTitle = styled(doc, 'label', { fontWeight: '600', fontSize: '12px' }, 'Подпись правила');
  labelTitle.setAttribute('for', 'ff-pick-label');
  const labelInput = styled(doc, 'input', {
    width: '100%', padding: '6px 8px', border: `1px solid ${COLORS.border}`, borderRadius: '8px',
    background: '#ffffff', color: COLORS.panelText, font: FONT, boxSizing: 'border-box',
  });
  labelInput.type = 'text';
  labelInput.name = 'label';
  labelInput.id = 'ff-pick-label';
  labelInput.maxLength = RULE_LABEL_MAX_LENGTH;
  labelInput.setAttribute('autocomplete', 'off');

  const modeTitle = styled(doc, 'label', { fontWeight: '600', fontSize: '12px' }, 'Что записывать в поле');
  modeTitle.setAttribute('for', 'ff-pick-mode');
  const modeSelect = styled(doc, 'select', {
    width: '100%', padding: '6px 8px', border: `1px solid ${COLORS.border}`, borderRadius: '8px',
    background: '#ffffff', color: COLORS.panelText, font: FONT, boxSizing: 'border-box',
  });
  modeSelect.name = 'mode';
  modeSelect.id = 'ff-pick-mode';
  for (const [value, text] of [['generator', 'Генератор тестовых данных'], ['fixed', 'Фиксированное значение']] as const) {
    const option = doc.createElement('option');
    option.value = value;
    option.textContent = text;
    modeSelect.append(option);
  }

  const genBlock = styled(doc, 'div', { display: 'flex', flexDirection: 'column', gap: '4px' });
  const genTitle = styled(doc, 'label', { fontWeight: '600', fontSize: '12px' }, 'Генератор');
  genTitle.setAttribute('for', 'ff-pick-generator');
  const genSelect = styled(doc, 'select', {
    width: '100%', padding: '6px 8px', border: `1px solid ${COLORS.border}`, borderRadius: '8px',
    background: '#ffffff', color: COLORS.panelText, font: FONT, boxSizing: 'border-box',
  });
  genSelect.name = 'generator';
  genSelect.id = 'ff-pick-generator';
  for (const generator of catalog.generators.list()) {
    const option = doc.createElement('option');
    option.value = generator.id;
    option.textContent = `${generator.title} (${generator.id})`;
    genSelect.append(option);
  }
  genBlock.append(genTitle, genSelect);

  const fixedBlock = styled(doc, 'div', { display: 'flex', flexDirection: 'column', gap: '4px' });
  const fixedTitle = styled(doc, 'label', { fontWeight: '600', fontSize: '12px' }, `Значение (до ${RULE_VALUE_MAX_LENGTH} символов)`);
  fixedTitle.setAttribute('for', 'ff-pick-value');
  const fixedInput = doc.createElement('textarea');
  fixedInput.name = 'value';
  fixedInput.id = 'ff-pick-value';
  fixedInput.maxLength = RULE_VALUE_MAX_LENGTH;
  fixedInput.rows = 3;
  fixedInput.placeholder = 'Значение, которое нужно записать в это поле';
  fixedInput.style.width = '100%';
  fixedInput.style.padding = '6px 8px';
  fixedInput.style.border = `1px solid ${COLORS.border}`;
  fixedInput.style.borderRadius = '8px';
  fixedInput.style.background = '#ffffff';
  fixedInput.style.color = COLORS.panelText;
  fixedInput.style.font = FONT;
  fixedInput.style.boxSizing = 'border-box';
  fixedInput.style.resize = 'vertical';
  fixedBlock.append(fixedTitle, fixedInput);

  const guardNote = styled(doc, 'div', {
    display: 'none', padding: '6px 8px', borderRadius: '8px', background: '#fff4d6', color: '#5c4300', fontSize: '12px',
  }, '');
  guardNote.setAttribute('role', 'status');

  const errorNote = styled(doc, 'div', {
    display: 'none', padding: '6px 8px', borderRadius: '8px', background: '#fee4e2', color: '#b42318', fontSize: '12px',
  }, '');
  errorNote.setAttribute('role', 'alert');

  const buttons = styled(doc, 'div', { display: 'flex', gap: '8px', justifyContent: 'flex-end' });
  const cancelBtn = styled(doc, 'button', {
    padding: '7px 12px', borderRadius: '8px', border: `1px solid ${COLORS.border}`, background: COLORS.secondaryBg,
    color: COLORS.secondaryText, font: FONT, fontWeight: '600', cursor: 'pointer',
  }, 'Отмена');
  cancelBtn.type = 'button';
  const saveBtn = styled(doc, 'button', {
    padding: '7px 12px', borderRadius: '8px', border: 'none', background: COLORS.primaryBg,
    color: COLORS.primaryText, font: FONT, fontWeight: '600', cursor: 'pointer',
  }, 'Сохранить');
  saveBtn.type = 'submit';
  buttons.append(cancelBtn, saveBtn);

  form.append(labelTitle, labelInput, modeTitle, modeSelect, genBlock, fixedBlock, guardNote, errorNote, buttons);
  panel.append(panelTitle, fieldName, fieldKey, form);
  shadow.append(panel);

  // Attribute-based reads keep the write-only scanner honest: page/DOM `.value` is only assigned.
  const readSelectedOption = (select: HTMLSelectElement): string => {
    const index = select.selectedIndex;
    const option = index >= 0 && index < select.options.length ? select.options[index] : null;
    return option ? (option.getAttribute('value') ?? '') : '';
  };

  const syncMode = (): void => {
    const fixed = readSelectedOption(modeSelect) === 'fixed';
    genBlock.style.display = fixed ? 'none' : 'flex';
    fixedBlock.style.display = fixed ? 'flex' : 'none';
    genSelect.disabled = fixed;
    fixedInput.disabled = !fixed;
  };
  modeSelect.addEventListener('change', syncMode);
  syncMode();

  const positionPanel = (): void => {
    if (panel.style.display === 'none') return;
    const rect = chosen ? rectUnion(chosen.members && chosen.members.length > 0 ? chosen.members : [chosen.element]) : null;
    const viewW = doc.defaultView?.innerWidth ?? 1024;
    const viewH = doc.defaultView?.innerHeight ?? 768;
    const panelW = panel.offsetWidth || 320;
    const panelH = panel.offsetHeight || 320;
    if (!rect) {
      panel.style.left = `${Math.max(12, Math.round((viewW - panelW) / 2))}px`;
      panel.style.top = `${Math.max(12, Math.round((viewH - panelH) / 2))}px`;
      return;
    }
    let left = rect.right + 12;
    if (left + panelW > viewW - 8) left = rect.left - panelW - 12;
    if (left < 8) left = Math.max(8, Math.min(viewW - panelW - 8, rect.left));
    let top = rect.top;
    if (top + panelH > viewH - 8) top = viewH - panelH - 8;
    if (top < 8) top = 8;
    panel.style.left = `${Math.round(left)}px`;
    panel.style.top = `${Math.round(top)}px`;
  };

  const updateHighlight = (): void => {
    showHighlight(chosen);
    positionPanel();
  };

  const toast = styled(doc, 'div', {
    position: 'fixed', right: '16px', bottom: '16px', padding: '9px 12px', borderRadius: '10px',
    background: '#1e1b4b', color: '#ffffff', font: FONT, fontWeight: '600', pointerEvents: 'none',
    boxShadow: '0 8px 24px rgba(0,0,0,0.3)', display: 'none', zIndex: '2147483647',
  }, '');
  toast.setAttribute('role', 'status');
  shadow.append(toast);

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    if (toastTimer !== null) {
      clearTimeout(toastTimer);
      toastTimer = null;
    }
    removePickingListeners();
    for (const cleanup of cleanups.splice(0)) {
      try {
        cleanup();
      } catch {
        // ignore
      }
    }
    host.remove();
  }

  const removePickingListeners = (): void => {
    // Picking-phase listeners are tracked separately so the panel keeps Esc/scroll working.
    for (const cleanup of pickingCleanups.splice(0)) {
      try {
        cleanup();
      } catch {
        // ignore
      }
    }
  };
  const listenPicking = (target: EventTarget, type: string, handler: EventListener, capture = true): void => {
    target.addEventListener(type, handler, capture);
    pickingCleanups.push(() => target.removeEventListener(type, handler, capture));
  };

  hintCancel.addEventListener('click', dispose);
  cancelBtn.addEventListener('click', dispose);

  const setHint = (text: string): void => {
    hintText.textContent = text;
  };

  const elementFromEvent = (event: Event): Element | null => {
    let target: EventTarget | null = null;
    try {
      const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
      target = path.length > 0 ? path[0] ?? null : event.target;
    } catch {
      target = event.target;
    }
    return target && typeof (target as Element).tagName === 'string' ? (target as Element) : null;
  };

  const candidateForElement = (el: Element | null): Candidate | null => {
    if (!el) return null;
    for (const candidate of candidates) {
      if (candidate.structural) continue;
      if (candidate.element === el) return candidate;
      if (candidate.members && candidate.members.includes(el)) return candidate;
    }
    return null;
  };

  const isInsidePicker = (el: Element | null): boolean => {
    if (!el) return false;
    try {
      // Nodes inside the picker's shadow root are not descendants of the host in the light DOM.
      return el === host || el.getRootNode() === shadow || host.contains(el);
    } catch {
      return false;
    }
  };

  const onHover = (event: Event): void => {
    if (chosen) return;
    const el = elementFromEvent(event);
    if (isInsidePicker(el)) return;
    showHighlight(candidateForElement(el));
  };

  const onPickClick = (event: Event): void => {
    if (chosen) return;
    const mouse = event as MouseEvent;
    const el = elementFromEvent(event);
    if (isInsidePicker(el)) return;
    // While picking, no page click may navigate or submit anything.
    mouse.preventDefault();
    mouse.stopPropagation();
    if (typeof mouse.stopImmediatePropagation === 'function') mouse.stopImmediatePropagation();
    if (!el) {
      setHint('Это не поле формы. Кликните по полю ввода или выберите другой элемент.');
      return;
    }
    const candidate = candidateForElement(el);
    if (!candidate) {
      setHint('Это не поле формы. Кликните по полю ввода или выберите другой элемент.');
      return;
    }
    choose(candidate);
  };

  const onPickKey = (event: Event): void => {
    const key = (event as KeyboardEvent).key;
    if (key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    if (chosen) {
      backToPicking();
    } else {
      dispose();
    }
  };

  function backToPicking(): void {
    chosen = null;
    panel.style.display = 'none';
    hint.style.display = 'flex';
    errorNote.style.display = 'none';
    showHighlight(null);
    attachPickingListeners();
  }

  let pickingAttached = false;

  function attachPickingListeners(): void {
    if (pickingAttached) return;
    pickingAttached = true;
    for (const target of docs) {
      listenPicking(target, 'click', onPickClick, true);
      listenPicking(target, 'mousemove', onHover, true);
      listenPicking(target, 'pointermove', onHover, true);
    }
  }

  function detachPickingListeners(): void {
    pickingAttached = false;
    removePickingListeners();
  }

  function choose(candidate: Candidate): void {
    chosen = candidate;
    detachPickingListeners();
    hint.style.display = 'none';
    showHighlight(candidate);

    fieldName.textContent = candidate.label || 'Поле без подписи';
    fieldKey.textContent = `${options.hostname} · ${candidate.key}`;
    labelInput.value = compactText(candidate.label, RULE_LABEL_MAX_LENGTH);
    modeSelect.selectedIndex = 0;
    if (genSelect.options.length > 0) genSelect.selectedIndex = 0;
    fixedInput.textContent = '';
    syncMode();
    errorNote.style.display = 'none';
    errorNote.textContent = '';

    if (candidate.guard !== null) {
      const reason = REASON_TEXT[candidate.guard] ?? candidate.guard;
      guardNote.textContent = `Правило не сможет заполнить это поле: ${reason}.`;
      guardNote.style.display = 'block';
      saveBtn.disabled = true;
      saveBtn.style.opacity = '0.55';
      saveBtn.style.cursor = 'default';
    } else {
      guardNote.style.display = 'none';
      saveBtn.disabled = false;
      saveBtn.style.opacity = '1';
      saveBtn.style.cursor = 'pointer';
    }

    panel.style.display = 'flex';
    positionPanel();
    try {
      labelInput.focus();
    } catch {
      // focus is best-effort
    }
  }

  const showError = (message: string): void => {
    errorNote.textContent = message;
    errorNote.style.display = 'block';
    positionPanel();
  };

  const onSave = (event: Event): void => {
    event.preventDefault();
    event.stopPropagation();
    if (!chosen || saveBtn.disabled) return;

    // The picker's own controls are read through FormData: page field values are never read.
    let data: FormData;
    try {
      data = new FormData(form);
    } catch {
      showError('Не удалось прочитать параметры правила.');
      return;
    }
    const modeRaw = data.get('mode');
    const mode = modeRaw === 'fixed' ? 'fixed' : 'generator';
    const rawLabel = data.get('label');
    const label = compactText(typeof rawLabel === 'string' ? rawLabel : '', RULE_LABEL_MAX_LENGTH) || compactText(chosen.label, RULE_LABEL_MAX_LENGTH) || 'Поле';

    const valueRaw = data.get('value');
    const value = typeof valueRaw === 'string' ? valueRaw : '';
    if (value.length > RULE_VALUE_MAX_LENGTH) {
      showError(`Значение длиннее ${RULE_VALUE_MAX_LENGTH} символов — сократите его.`);
      return;
    }
    // A rule on a checkbox ticks it only when the value is truthy (true/1/on/yes/да).
    if (chosen.descriptor.control === 'checkbox' && mode === 'fixed') {
      const lower = value.trim().toLowerCase();
      const truthy = lower === 'true' || lower === '1' || lower === 'on' || lower === 'yes' || lower === 'да';
      if (!truthy) {
        showError('Для чекбокса фиксированное значение должно быть true, 1, on, yes или да (иначе флажок не отметится).');
        return;
      }
    }

    const selector = buildFieldSelector(chosen.element);
    const generatorRaw = data.get('generator') ?? readSelectedOption(genSelect);
    const raw: Record<string, unknown> = mode === 'fixed'
      ? { fieldKey: chosen.key, label, mode: 'fixed', value, enabled: true, ...(selector !== undefined ? { selector } : {}) }
      : {
          fieldKey: chosen.key, label, mode: 'generator',
          generatorId: typeof generatorRaw === 'string' ? generatorRaw : '', enabled: true,
          ...(selector !== undefined ? { selector } : {}),
        };
    const rule = sanitizeFieldRule(raw, { isKnownGenerator: (id) => catalog.generators.has(id) });
    if (!rule) {
      showError('Проверьте параметры правила: генератор должен существовать, значение — до 5000 символов.');
      return;
    }

    saveBtn.disabled = true;
    void options.saveRule(rule).then(
      (result) => {
        if (disposed) return;
        if (!result.ok) {
          saveBtn.disabled = false;
          showError(result.message || 'Не удалось сохранить правило. Попробуйте ещё раз.');
          return;
        }
        showSavedToast();
      },
      () => {
        if (disposed) return;
        saveBtn.disabled = false;
        showError('Не удалось сохранить правило. Попробуйте ещё раз.');
      },
    );
  };

  function showSavedToast(): void {
    detachPickingListeners();
    hint.style.display = 'none';
    panel.style.display = 'none';
    highlight.style.display = 'none';
    toast.textContent = `Правило для поля «${chosen?.label ?? ''}» сохранено.`;
    toast.style.display = 'block';
    toastTimer = setTimeout(() => {
      toastTimer = null;
      dispose();
    }, TOAST_MS);
  }

  form.addEventListener('submit', onSave);
  form.addEventListener('click', (event) => event.stopPropagation());
  form.addEventListener('keydown', (event) => {
    if ((event as KeyboardEvent).key === 'Enter' && (event.target as Element | null)?.tagName !== 'TEXTAREA') {
      event.preventDefault();
      onSave(event);
    }
  });

  // ---- Discover candidates across the top document and same-origin iframes ----
  const discovery = discoverFields(doc);
  candidates = discovery.candidates.filter((candidate) => !candidate.structural);
  const docs = new Set<Document>([doc]);
  for (const candidate of candidates) {
    try {
      const owner = candidate.element.ownerDocument;
      if (owner && !docs.has(owner)) docs.add(owner);
    } catch {
      // ignore
    }
  }

  // ---- Global listeners (Esc, scroll/resize repositioning) ----
  for (const target of docs) {
    listen(target, 'keydown', onPickKey, true);
    listen(target, 'scroll', () => updateHighlight(), true);
    const view = target.defaultView;
    if (view) listen(view, 'resize', () => updateHighlight(), true);
  }

  attachPickingListeners();

  if (candidates.length === 0) {
    setHint('На странице не найдено полей формы. Esc — закрыть.');
  }

  return {
    host,
    dispose,
  };
}
