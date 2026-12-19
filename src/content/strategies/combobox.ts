// Custom ARIA combobox / listbox strategy: opens the widget, waits for options with a
// bounded timeout, picks an option by its visible TEXT and clicks it safely.
// Never reads field values; never clicks buttons/links/submit controls.
import type { DataType, FieldDescriptor } from '../../shared/fields';
import type { FillOutcome, FillStrategy, StrategyContext } from '../strategy';
import { ok, pressEscape, remainingMs, skipped, unknown } from '../strategy';
import { clickRefusal, safeClick } from '../dom/safe-click';
import { isHiddenForUser } from '../dom/visibility';
import { waitFor } from '../dom/wait';
import { matchOption, type OptionItem } from '../../core/options';

export interface ComboboxTimeouts {
  /** How long to wait for the listbox to appear after the click. */
  openMs: number;
  /** How long to wait for options to be rendered. */
  optionsMs: number;
  /** How long to wait for the widget to close after choosing. */
  closeMs: number;
}

export const DEFAULT_COMBOBOX_TIMEOUTS: ComboboxTimeouts = { openMs: 1500, optionsMs: 1500, closeMs: 600 };

function rootOf(el: Element): ParentNode {
  const root = el.getRootNode();
  if (root && typeof (root as Document).querySelectorAll === 'function') return root as ParentNode;
  return el.ownerDocument;
}

function isVisibleOption(el: Element): boolean {
  if (isHiddenForUser(el)) return false;
  const parent = el.parentElement;
  if (parent && parent !== el.ownerDocument.body && isHiddenForUser(parent)) return false;
  return true;
}

function findOpenListbox(trigger: Element): Element | null {
  const root = rootOf(trigger);
  const doc = trigger.ownerDocument;
  const candidates: Element[] = [];

  const ids = `${trigger.getAttribute('aria-controls') ?? ''} ${trigger.getAttribute('aria-owns') ?? ''}`.split(/\s+/).filter(Boolean);
  for (const id of ids) {
    const el = (root as Document | ShadowRoot).getElementById?.(id) ?? doc.getElementById(id);
    if (el) candidates.push(el);
  }
  try {
    candidates.push(...Array.from(root.querySelectorAll('[role="listbox"]')));
  } catch {
    // ignore
  }
  if (root !== doc) {
    try {
      candidates.push(...Array.from(doc.querySelectorAll('[role="listbox"]')));
    } catch {
      // ignore
    }
  }
  for (const candidate of candidates) {
    if (candidate === trigger) continue;
    if (isHiddenForUser(candidate)) continue;
    return candidate;
  }
  return null;
}

function optionsIn(listbox: Element): Element[] {
  const options: Element[] = [];
  const roleSelector = '[role="option"], [role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"], [role="treeitem"]';
  if (listbox.matches(roleSelector)) options.push(listbox);
  try {
    options.push(...Array.from(listbox.querySelectorAll(roleSelector)));
  } catch {
    // ignore
  }
  return options.filter(isVisibleOption);
}

/** Heuristic: a listbox that reports more items than it renders is virtualized. */
function looksVirtualized(listbox: Element, options: readonly Element[]): boolean {
  if (listbox.getAttribute('aria-busy') === 'true') return false;
  if (listbox.hasAttribute('data-virtualized')) return true;
  const rowCount = Number(listbox.getAttribute('aria-rowcount') ?? NaN);
  if (Number.isFinite(rowCount) && rowCount > options.length) return true;
  for (const option of options) {
    const setSize = Number(option.getAttribute('aria-setsize') ?? NaN);
    if (Number.isFinite(setSize) && setSize > options.length && setSize > 1) return true;
  }
  return false;
}

type ComboboxChoice =
  | { kind: 'matched'; option: Element; fallback: boolean }
  | { kind: 'no_options' }
  | { kind: 'not_found' };

function findMatchingOption(options: readonly Element[], preferred: string | null, dataType: DataType, noFallback: boolean): ComboboxChoice {
  if (options.length === 0) return { kind: 'no_options' };
  const items: OptionItem[] = options.map((option) => {
    const item: OptionItem = { text: option.textContent ?? '' };
    const raw = option.getAttribute('value');
    if (raw !== null) item.valueAttr = raw;
    if (option.getAttribute('aria-disabled') === 'true') item.disabled = true;
    return item;
  });
  const match = matchOption(items, preferred, dataType, { noFallback });
  if (match.kind !== 'matched') return match;
  const option = options[match.index];
  return option ? { kind: 'matched', option, fallback: match.fallback } : { kind: 'no_options' };
}

function isExpanded(trigger: Element): boolean | null {
  const value = trigger.getAttribute('aria-expanded');
  if (value === 'true') return true;
  if (value === 'false') return false;
  return null;
}

export class AriaComboboxStrategy implements FillStrategy {
  readonly id = 'aria-combobox';
  private readonly timeouts: ComboboxTimeouts;

  constructor(timeouts: Partial<ComboboxTimeouts> = {}) {
    this.timeouts = { ...DEFAULT_COMBOBOX_TIMEOUTS, ...timeouts };
  }

  supports(descriptor: FieldDescriptor, _dataType: DataType): boolean {
    return descriptor.control === 'combobox';
  }

  async fill(ctx: StrategyContext): Promise<FillOutcome> {
    const trigger = ctx.candidate.element;

    const refusal = clickRefusal(trigger);
    if (refusal !== null) {
      return skipped('submit_control', `Открытие виджета запрещено: ${refusal}`);
    }

    const budget = (wanted: number): number => Math.min(wanted, remainingMs(ctx));
    if (remainingMs(ctx) <= 0) return unknown('deadline_exceeded');

    // 1. Open the widget.
    try {
      safeClick(trigger);
    } catch (error) {
      return unknown('widget_not_opened', error instanceof Error ? error.message : undefined);
    }

    // 2. Wait for the listbox to become visible.
    let listbox: Element | null = null;
    const openTimeout = budget(this.timeouts.openMs);
    if (openTimeout > 0) {
      listbox = await waitFor<Element>(() => findOpenListbox(trigger), {
        timeoutMs: openTimeout,
        observe: trigger.ownerDocument.body ?? trigger.ownerDocument.documentElement,
      });
    }
    if (!listbox) {
      pressEscape(trigger);
      return unknown('widget_not_opened', 'Список не появился после клика');
    }

    // 3. Wait for options (some widgets render them asynchronously).
    let options: Element[] = [];
    const optionsTimeout = budget(this.timeouts.optionsMs);
    const found = await waitFor<Element[]>(() => {
      const current = findOpenListbox(trigger) ?? listbox;
      const list = optionsIn(current);
      return list.length > 0 ? list : null;
    }, { timeoutMs: optionsTimeout, observe: listbox, intervalMs: 30 });
    options = found ?? optionsIn(listbox);

    if (options.length === 0) {
      pressEscape(trigger);
      return skipped('no_options', 'В открытом списке нет вариантов');
    }

    // 4. Virtualized widgets are out of scope: report honestly instead of guessing.
    const currentListbox = findOpenListbox(trigger) ?? listbox;
    if (looksVirtualized(currentListbox, options)) {
      pressEscape(trigger);
      return skipped('virtualized_widget', `Отрисовано вариантов: ${options.length}`);
    }

    // 5. Choose an option semantically (synonyms, formats) by visible text; placeholders are never clicked.
    const match = findMatchingOption(options, ctx.generated, ctx.dataType, ctx.ruleApplied === true);
    if (match.kind === 'no_options') {
      pressEscape(trigger);
      return skipped('no_options', 'В открытом списке нет доступных вариантов');
    }
    if (match.kind === 'not_found') {
      pressEscape(trigger);
      return skipped('option_not_found');
    }
    const optionRefusal = clickRefusal(match.option);
    if (optionRefusal !== null) {
      pressEscape(trigger);
      return skipped('unsupported_control', `Вариант нельзя выбрать безопасным кликом: ${optionRefusal}`);
    }
    try {
      safeClick(match.option);
    } catch (error) {
      pressEscape(trigger);
      return unknown('option_not_found', error instanceof Error ? error.message : undefined);
    }

    // 6. Best-effort wait until the widget reports the choice (closed list or selected option).
    const closeTimeout = budget(this.timeouts.closeMs);
    if (closeTimeout > 0) {
      await waitFor<boolean>(() => {
        const expanded = isExpanded(trigger);
        const listClosed = findOpenListbox(trigger) === null;
        const selected = match.option.getAttribute('aria-selected') === 'true' || trigger.getAttribute('aria-activedescendant') === match.option.getAttribute('id');
        if (expanded === false || selected) return true;
        return expanded === null && listClosed ? true : null;
      }, { timeoutMs: closeTimeout, observe: trigger.ownerDocument.body ?? trigger.ownerDocument.documentElement, intervalMs: 30 });
    }

    if (match.fallback) {
      return ok('Значение профиля отсутствует в списке — выбран доступный вариант');
    }
    return ok();
  }
}
