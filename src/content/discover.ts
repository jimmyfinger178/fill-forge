// Field discovery: walks light DOM, open shadow roots and same-origin iframes.
// Reads structural attributes and label texts only — never field values.
import type { ControlKind, FieldDescriptor } from '../shared/fields';
import type { ReasonCode } from '../shared/result';
import { isCaptchaContainer, isCaptchaFrame, isDisabled, isInsideCaptcha, isReadonly } from './guards';
import { isHiddenForUser } from './dom/visibility';
import type { Candidate } from './model';

export interface DiscoveryOptions {
  /** Maximum number of candidates collected (safety limit). */
  maxCandidates?: number;
  /** Maximum iframe/shadow nesting depth. */
  maxDepth?: number;
}

export interface DiscoveryResult {
  candidates: Candidate[];
  /** Number of nodes visited (diagnostics only). */
  visited: number;
  /** True when the candidate limit was hit. */
  truncated: boolean;
}

const MAX_LABEL_LENGTH = 80;
const NON_FIELD_INPUT_TYPES = new Set(['submit', 'image', 'reset', 'button']);
// 'month' and 'datetime-local' are not supported either: the generator produces a full
// date (YYYY-MM-DD) which the browser would reject for those input types.
const UNSUPPORTED_INPUT_TYPES = new Set(['file', 'range', 'color', 'time', 'week', 'month', 'datetime-local']);

function cleanText(raw: string | null | undefined): string {
  if (!raw) return '';
  // Strip control characters, collapse whitespace, truncate untrusted label text.
  let out = '';
  for (const ch of raw) {
    const code = ch.codePointAt(0) ?? 0;
    if (code < 32 || code === 127) {
      if (ch === '\n' || ch === '\t' || ch === '\r') out += ' ';
      continue;
    }
    out += ch;
  }
  return out.replace(/\s+/g, ' ').trim().slice(0, MAX_LABEL_LENGTH);
}

function getRoot(el: Element): Document | ShadowRoot {
  return el.getRootNode() as Document | ShadowRoot;
}

function queryByIdInRoot(root: Document | ShadowRoot, id: string): Element | null {
  if (!id) return null;
  try {
    return root.getElementById ? root.getElementById(id) : null;
  } catch {
    return null;
  }
}

function labelFromIds(el: Element, attr: string, root: Document | ShadowRoot): string {
  const ids = (el.getAttribute(attr) ?? '').split(/\s+/).filter(Boolean).slice(0, 3);
  const parts: string[] = [];
  for (const id of ids) {
    const target = queryByIdInRoot(root, id) ?? el.ownerDocument.getElementById(id);
    if (target && target !== el) parts.push(target.textContent ?? '');
  }
  return cleanText(parts.join(' '));
}

/** Extracts a human-readable label using only structural attributes and label text. */
export function extractLabel(el: Element, control: ControlKind): string {
  const root = getRoot(el);
  const ariaLabel = cleanText(el.getAttribute('aria-label'));
  if (ariaLabel) return ariaLabel;

  const labelledBy = labelFromIds(el, 'aria-labelledby', root);
  if (labelledBy) return labelledBy;

  if (control !== 'contenteditable' && control !== 'combobox') {
    const labels = (el as HTMLInputElement).labels;
    if (labels && labels.length > 0) {
      const text = Array.from(labels)
        .map((label) => label.textContent ?? '')
        .join(' ');
      const cleaned = cleanText(text);
      if (cleaned) return cleaned;
    }
  }

  // Wrapping <label> for custom controls.
  const wrapping = el.closest('label');
  if (wrapping) {
    const cleaned = cleanText(wrapping.textContent);
    if (cleaned) return cleaned.slice(0, MAX_LABEL_LENGTH);
  }

  const placeholder = cleanText(el.getAttribute('placeholder'));
  const contextual = contextualLabel(el, root);
  if (placeholder) return placeholder;

  const title = cleanText(el.getAttribute('title'));
  if (title) return title;

  return contextual || cleanText(el.getAttribute('name') || el.getAttribute('id'));
}

/**
 * Looks for a short caption placed just before the field in grid/table layouts:
 * a cell of the same row (`<td>Card Number:</td><td><input></td>`) or a previous
 * sibling inside a wrapper. Structural text only; never reads field values.
 */
function contextualLabel(el: Element, root: Document | ShadowRoot): string {
  const MAX_DEPTH = 3;
  let node: Element | null = el;
  for (let depth = 0; depth < MAX_DEPTH && node; depth++) {
    const parent: Element | null = node.parentElement;
    if (!parent || parent === (root as unknown as Element) || parent === el.ownerDocument.body || parent.tagName === 'FORM') break;
    let sibling = node.previousElementSibling;
    let steps = 0;
    while (sibling && steps < 2) {
      const text = cleanText(sibling.textContent);
      const hasControls = sibling.matches('input, select, textarea, button') || sibling.querySelector('input, select, textarea, button') !== null;
      if (text && !hasControls && text.length <= MAX_LABEL_LENGTH) return text.replace(/[:*]+$/, '').trim();
      sibling = sibling.previousElementSibling;
      steps++;
    }
    node = parent;
  }
  return '';
}

function detectControl(el: Element): ControlKind | null {
  const tag = el.tagName;
  if (tag === 'TEXTAREA') return 'textarea';
  if (tag === 'SELECT') return 'select';
  if (tag === 'INPUT') {
    const type = (el.getAttribute('type') ?? 'text').toLowerCase();
    if (NON_FIELD_INPUT_TYPES.has(type)) return null;
    if (type === 'checkbox') return 'checkbox';
    if (type === 'radio') return 'radio';
    return 'input';
  }
  const role = (el.getAttribute('role') ?? '').toLowerCase();
  const hasPopup = el.getAttribute('aria-haspopup');
  const widgetLike = role === 'combobox' || hasPopup === 'listbox' || hasPopup === 'true';
  if (tag === 'BUTTON' || tag === 'A') {
    // Only widget triggers are fields; plain buttons and links are never candidates.
    return widgetLike ? 'combobox' : null;
  }
  if (tag === 'OPTION' || tag === 'OPTGROUP') return null;

  if (role === 'combobox' || role === 'listbox' && el.hasAttribute('aria-haspopup')) return 'combobox';
  if (widgetLike) return 'combobox';

  if (el.getAttribute('contenteditable') === '' || el.getAttribute('contenteditable') === 'true' || el.getAttribute('contenteditable') === 'plaintext-only') {
    return 'contenteditable';
  }
  return null;
}

function parseNumber(raw: string | null): number | null {
  if (raw === null || raw.trim() === '') return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

function parseMaxLength(raw: string | null): number | null {
  if (raw === null) return null;
  const value = Number(raw);
  return Number.isInteger(value) && value >= 0 ? value : null;
}

function buildDescriptor(el: Element, control: ControlKind): FieldDescriptor {
  const inputType = control === 'input' || control === 'checkbox' || control === 'radio' ? (el.getAttribute('type') ?? 'text').toLowerCase() : null;
  return {
    key: '',
    index: 0,
    control,
    inputType,
    name: cleanText(el.getAttribute('name')) || cleanText(el.getAttribute('id')),
    id: cleanText(el.getAttribute('id')),
    autocomplete: cleanText(el.getAttribute('autocomplete')).toLowerCase(),
    placeholder: cleanText(el.getAttribute('placeholder')),
    ariaLabel: cleanText(el.getAttribute('aria-label')),
    label: extractLabel(el, control),
    role: cleanText(el.getAttribute('role')).toLowerCase(),
    maxLength: parseMaxLength(el.getAttribute('maxlength')),
    min: parseNumber(el.getAttribute('min')),
    max: parseNumber(el.getAttribute('max')),
    multiple: el.hasAttribute('multiple'),
  };
}

function guardFor(el: Element, control: ControlKind, inputType: string | null): { guard: ReasonCode | null; detail: string | null } {
  // CAPTCHA is checked first: even hidden CAPTCHA fields are reported as CAPTCHA, not as hidden.
  if (isInsideCaptcha(el)) return { guard: 'captcha', detail: null };
  // Submit-like and file inputs are always reported as such, regardless of visibility.
  if (inputType === 'file') return { guard: 'file_input', detail: null };
  if (isHiddenForUser(el)) return { guard: 'hidden', detail: null };
  if (inputType !== null && UNSUPPORTED_INPUT_TYPES.has(inputType)) return { guard: 'unsupported_control', detail: inputType };
  if (isDisabled(el)) return { guard: 'disabled', detail: null };
  if (isReadonly(el)) return { guard: 'readonly', detail: null };
  if (control === 'select' && (el as HTMLSelectElement).multiple) return { guard: 'unsupported_control', detail: 'select[multiple]' };
  return { guard: null, detail: null };
}

function signatureOf(descriptor: FieldDescriptor, control: ControlKind): string {
  const raw = descriptor.name || descriptor.id || descriptor.autocomplete || descriptor.label || descriptor.placeholder || control;
  const clean = raw.toLowerCase().replace(/[^a-zа-яё0-9]+/gi, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  return clean || 'field';
}

interface WalkState {
  candidates: Candidate[];
  visited: number;
  truncated: boolean;
  maxCandidates: number;
  maxDepth: number;
  occurrences: Map<string, number>;
  /** Representative of each radio group, keyed by root scope + form owner + name. */
  radioGroups: Map<string, Candidate>;
  forms: Map<Element, number>;
}

/**
 * Label of a radio group: <fieldset> > <legend> first, then a radiogroup
 * aria-label/aria-labelledby, then a short contextual caption, then the name.
 * Structural text only; never field values.
 */
function extractRadioGroupLabel(rep: Element, control: ControlKind, root: Document | ShadowRoot): string {
  // Nearest fieldset within the same root (do not cross shadow boundaries via nextAncestorElement).
  let node: Element | null = rep.parentElement;
  while (node && node !== (root as unknown as Element)) {
    if (node.tagName === 'FIELDSET') {
      for (const child of Array.from(node.children)) {
        if (child.tagName === 'LEGEND') {
          const legend = cleanText(child.textContent);
          if (legend) return legend;
        }
      }
      const fsLabel = cleanText(node.getAttribute('aria-label')) || labelFromIds(node, 'aria-labelledby', root);
      if (fsLabel) return fsLabel;
      break;
    }
    node = node.parentElement;
  }
  const group = rep.closest('[role="radiogroup"]');
  if (group) {
    const groupLabel = cleanText(group.getAttribute('aria-label')) || labelFromIds(group, 'aria-labelledby', root);
    if (groupLabel) return groupLabel;
  }
  const contextual = contextualLabel(node ?? rep, root);
  if (contextual) return contextual;
  const own = extractLabel(rep, control);
  if (own && own !== cleanText(rep.getAttribute('name'))) return own;
  return cleanText(rep.getAttribute('name') || rep.getAttribute('id'));
}

function radioGuard(members: readonly Element[]): { guard: ReasonCode | null; detail: string | null } {
  // CAPTCHA and hidden apply to the group as a whole; disabled/hidden options are filtered
  // by the radio strategy, so a group is skipped as disabled only when every option is disabled.
  if (members.some((m) => isInsideCaptcha(m))) return { guard: 'captcha', detail: null };
  if (members.every((m) => isHiddenForUser(m))) return { guard: 'hidden', detail: null };
  if (members.every((m) => isDisabled(m))) return { guard: 'disabled', detail: null };
  // Readonly does not apply to native radios (the attribute is ignored by browsers),
  // so it is not a group guard; aria-readonly on every option is honoured by the strategy.
  return { guard: null, detail: null };
}

function addCandidate(state: WalkState, element: Element, frame: 'top' | 'iframe', control: ControlKind, scope: string, members?: Element[]): Candidate | null {
  if (state.candidates.length >= state.maxCandidates) {
    state.truncated = true;
    return null;
  }
  const descriptor = buildDescriptor(element, control);
  const inputType = descriptor.inputType;
  let guard: ReasonCode | null;
  let detail: string | null;
  if (control === 'radio' && members && members.length > 0) {
    // One candidate per radio group: the label is the group caption (fieldset legend, etc.).
    descriptor.label = extractRadioGroupLabel(element, control, getRoot(element));
    ({ guard, detail } = radioGuard(members));
  } else {
    ({ guard, detail } = guardFor(element, control, inputType));
  }
  const signature = signatureOf(descriptor, control);
  const occurrenceKey = `${scope}|${signature}`;
  const occurrence = state.occurrences.get(occurrenceKey) ?? 0;
  state.occurrences.set(occurrenceKey, occurrence + 1);
  const index = state.candidates.length;
  // Stable key: scope + signature (+ occurrence suffix for duplicates). It does not depend
  // on the field's position among other fields, so rules and deterministic choices survive
  // unrelated page changes.
  const key = occurrence === 0 ? `${scope}:${signature}` : `${scope}:${signature}#${occurrence}`;
  descriptor.key = key;
  descriptor.index = index;
  const label = descriptor.label || descriptor.name || `Поле ${index + 1}`;
  const candidate: Candidate = {
    key,
    element,
    frame,
    descriptor,
    label: label.slice(0, MAX_LABEL_LENGTH),
    guard,
    detail: guard === 'unsupported_control' && detail ? `Тип: ${detail}` : detail,
  };
  if (members && members.length > 0) candidate.members = [...members];
  state.candidates.push(candidate);
  return candidate;
}

function addStructuralSkip(state: WalkState, element: Element, frame: 'top' | 'iframe', reason: ReasonCode, label: string, detail: string | null): void {
  if (state.candidates.length >= state.maxCandidates) {
    state.truncated = true;
    return;
  }
  const index = state.candidates.length;
  const signature = reason.replace(/_/g, '-');
  const key = `${index}:${signature}`;
  const descriptor: FieldDescriptor = {
    key,
    index,
    control: 'combobox',
    inputType: null,
    name: '',
    id: cleanText(element.getAttribute('id')),
    autocomplete: '',
    placeholder: '',
    ariaLabel: '',
    label,
    role: cleanText(element.getAttribute('role')).toLowerCase(),
    maxLength: null,
    min: null,
    max: null,
    multiple: false,
  };
  state.candidates.push({ key, element, frame, descriptor, label, guard: reason, detail, structural: true });
}

function walkRoot(root: ParentNode, frame: 'top' | 'iframe', scope: string, depth: number, state: WalkState, options: DiscoveryOptions): void {
  if (depth > state.maxDepth) return;
  let elements: Element[];
  try {
    elements = Array.from(root.querySelectorAll('*'));
  } catch {
    return;
  }

  for (const el of elements) {
    if (state.candidates.length >= state.maxCandidates) {
      state.truncated = true;
      return;
    }
    state.visited++;

    const tag = el.tagName.toLowerCase();

    // FillForge's own overlays (badge, confirmation, picker) live in an open shadow root:
    // their panel controls are UI, never form fields of the page.
    if (el.hasAttribute('data-fillforge-ui')) continue;

    // --- iframes ---
    if (tag === 'iframe' || tag === 'frame') {
      handleFrame(el, frame, scope, depth, state, options);
      continue;
    }

    // --- CAPTCHA containers: recorded as skipped, descendants are never touched ---
    if (isCaptchaContainer(el)) {
      addStructuralSkip(state, el, frame, 'captcha', cleanText(el.getAttribute('aria-label') || el.getAttribute('data-sitekey') || el.getAttribute('title') || 'CAPTCHA'), null);
      continue;
    }

    // --- open shadow root: descend into it (the host itself is not a field) ---
    const shadow = el.shadowRoot;
    if (shadow) {
      walkRoot(shadow, frame, `${scope}s:${el.id || state.visited}`, depth + 1, state, options);
      continue;
    }

    // --- custom element with no visible light DOM: likely a closed shadow root ---
    if (tag.includes('-') && el.children.length === 0 && (el.textContent ?? '').trim() === '') {
      addStructuralSkip(state, el, frame, 'closed_shadow', cleanText(el.getAttribute('aria-label') || el.getAttribute('title') || el.id || tag), `Элемент <${tag}>`);
      continue;
    }

    const control = detectControl(el);
    if (control === 'radio') {
      const name = (el.getAttribute('name') ?? '').trim();
      const formEl = (el as HTMLInputElement).form ?? null;
      let formId = 'none';
      if (formEl) {
        let id = state.forms.get(formEl);
        if (id === undefined) {
          id = state.forms.size;
          state.forms.set(formEl, id);
        }
        formId = `f${id}`;
      }
      // Unnamed radios are never grouped with others (HTML semantics).
      const groupKey = name !== '' ? `${scope}|${formId}|${name}` : `${scope}|anon|${state.visited}`;
      const existing = state.radioGroups.get(groupKey);
      if (existing) {
        existing.members?.push(el);
        continue;
      }
      const created = addCandidate(state, el, frame, 'radio', scope, [el]);
      if (created) state.radioGroups.set(groupKey, created);
      continue;
    }
    if (control) {
      addCandidate(state, el, frame, control, scope);
    }
  }
}

function handleFrame(iframe: Element, frame: 'top' | 'iframe', scope: string, depth: number, state: WalkState, options: DiscoveryOptions): void {
  if (isCaptchaFrame(iframe)) {
    addStructuralSkip(state, iframe, frame, 'captcha', 'CAPTCHA (iframe)', null);
    return;
  }
  if (depth >= state.maxDepth) {
    addStructuralSkip(state, iframe, frame, 'unreachable_frame', 'Вложенный фрейм', 'Превышена глубина вложенности');
    return;
  }
  const label = cleanText(iframe.getAttribute('title') || iframe.getAttribute('name') || 'Встроенный фрейм');
  // Cross-origin frames are out of scope: detect by URL origin first (without touching
  // their content), then by the browser hiding contentDocument.
  const rawSrc = (iframe.getAttribute('src') ?? '').trim();
  if (rawSrc !== '' && !/^(about:|javascript:|data:|blob:)/i.test(rawSrc)) {
    try {
      const doc = iframe.ownerDocument;
      const frameUrl = new URL(rawSrc, doc.baseURI);
      const pageOrigin = doc.location.origin;
      const sameOrigin = pageOrigin !== 'null' ? frameUrl.origin === pageOrigin : frameUrl.protocol === doc.location.protocol && frameUrl.host === doc.location.host;
      if (!sameOrigin) {
        addStructuralSkip(state, iframe, frame, 'cross_origin_iframe', label, null);
        return;
      }
    } catch {
      // Unparseable src: fall through to the contentDocument check.
    }
  }
  let doc: Document | null = null;
  try {
    doc = (iframe as HTMLIFrameElement).contentDocument;
  } catch {
    doc = null;
  }
  if (!doc) {
    addStructuralSkip(state, iframe, frame, 'cross_origin_iframe', label, null);
    return;
  }
  try {
    // Confirm the document is actually reachable (cross-origin access throws on any property read).
    void doc.documentElement?.tagName;
  } catch {
    addStructuralSkip(state, iframe, frame, 'cross_origin_iframe', label, null);
    return;
  }
  walkRoot(doc, 'iframe', `${scope}f:${cleanText(iframe.getAttribute('id') || iframe.getAttribute('name') || String(state.visited))}`, depth + 1, state, options);
}

/** Discovers candidate fields in the given document. */
export function discoverFields(doc: Document, options: DiscoveryOptions = {}): DiscoveryResult {
  const state: WalkState = {
    candidates: [],
    visited: 0,
    truncated: false,
    maxCandidates: options.maxCandidates ?? 400,
    maxDepth: options.maxDepth ?? 3,
    occurrences: new Map(),
    radioGroups: new Map(),
    forms: new Map(),
  };
  try {
    walkRoot(doc, 'top', 'd', 0, state, options);
  } catch {
    // Never let discovery throw into the page: return whatever was collected.
  }
  // Radio guards depend on the whole group, which is only complete after the walk.
  for (const candidate of state.candidates) {
    if (candidate.descriptor.control === 'radio' && candidate.members && candidate.members.length > 0) {
      const groupGuard = radioGuard(candidate.members);
      candidate.guard = groupGuard.guard;
      candidate.detail = groupGuard.detail;
    }
  }
  return { candidates: state.candidates, visited: state.visited, truncated: state.truncated };
}
