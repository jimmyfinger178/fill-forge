// Radio-group strategy: one report entry per group, consistent with the single persona
// for gender/salutation groups and a deterministic free choice for every other group.
// The chosen option is written through the native `checked` setter + input/change events;
// no synthetic click is dispatched. Option texts and value ATTRIBUTES are read via
// getAttribute/textContent only (never `.value`), so hostile page getters cannot break filling.
import type { DataType, FieldDescriptor } from '../../shared/fields';
import { matchOption, type OptionItem } from '../../core/options';
import { fieldRng } from '../../core/rng';
import type { MatchOptionOptions } from '../../core/options';
import { compactText } from '../../shared/text';
import type { FillOutcome, FillStrategy, StrategyContext } from '../strategy';
import { ok, skipped, unknown } from '../strategy';
import { isDisabled } from '../guards';
import { isHiddenForUser } from '../dom/visibility';
import { setCheckedNative } from '../dom/write';

/** Visible label of one radio option: label text, aria-label or title (never a value). */
export function radioOptionLabel(el: Element): string {
  const labels = (el as HTMLInputElement).labels;
  if (labels && labels.length > 0) {
    const text = compactText(Array.from(labels).map((label) => label.textContent ?? '').join(' '), 80);
    if (text) return text;
  }
  const aria = compactText(el.getAttribute('aria-label'), 80);
  if (aria) return aria;
  const title = compactText(el.getAttribute('title'), 80);
  if (title) return title;
  const wrapping = el.closest('label');
  if (wrapping) {
    const text = compactText(wrapping.textContent, 80);
    if (text) return text;
  }
  const id = el.getAttribute('id');
  if (id) {
    try {
      const root = el.getRootNode() as Document | ShadowRoot;
      const target = root.getElementById ? root.getElementById(id) : null;
      const text = compactText(target?.textContent, 80);
      if (text) return text;
    } catch {
      // ignore
    }
  }
  return compactText(el.getAttribute('value'), 80);
}

interface RadioOption {
  index: number;
  element: Element;
  text: string;
  valueAttr?: string;
  disabled: boolean;
}

function radioOptions(members: readonly Element[]): RadioOption[] {
  return members.map((element, index) => {
    // aria-readonly on an option makes it ineligible; native readonly is ignored by browsers for radios.
    const readOnly = element.getAttribute('aria-readonly') === 'true';
    const option: RadioOption = {
      index,
      element,
      text: radioOptionLabel(element),
      disabled: isDisabled(element) || isHiddenForUser(element) || readOnly,
    };
    const raw = element.getAttribute('value');
    if (raw !== null) option.valueAttr = raw;
    return option;
  });
}

/** Deterministic index among the available options from the field's own seed stream. */
function freeChoiceIndex(seed: string, profileId: string, fieldKey: string, availableCount: number): number {
  if (availableCount <= 0) return -1;
  return fieldRng(seed, profileId, fieldKey).int(0, availableCount - 1);
}

export class RadioStrategy implements FillStrategy {
  readonly id = 'radio';

  supports(descriptor: FieldDescriptor, dataType: DataType): boolean {
    return descriptor.control === 'radio' && (dataType === 'choice' || dataType === 'gender' || dataType === 'title');
  }

  fill(ctx: StrategyContext): Promise<FillOutcome> {
    const members = ctx.candidate.members ?? [ctx.candidate.element];
    try {
      const options = radioOptions(members);
      const available = options.filter((o) => !o.disabled);
      if (available.length === 0) return Promise.resolve(skipped('disabled'));

      let chosen: RadioOption | undefined;
      if (ctx.ruleApplied === true && ctx.generated !== null) {
        // User rule: the preferred option must match strictly (text or value attribute);
        // a rule never falls back to an arbitrary option.
        const items: OptionItem[] = options.map((o) => {
          const item: OptionItem = { text: o.text, disabled: o.disabled };
          if (o.valueAttr !== undefined) item.valueAttr = o.valueAttr;
          return item;
        });
        const match = matchOption(items, ctx.generated, ctx.dataType, { noFallback: true });
        if (match.kind === 'matched') chosen = options[match.index];
        if (!chosen) return Promise.resolve(skipped(match.kind === 'no_options' ? 'no_options' : 'option_not_found'));
      } else if (ctx.dataType === 'gender' || ctx.dataType === 'title') {
        if (ctx.choiceKind === 'persona' && ctx.generated !== null) {
          // Persona-linked group: strict semantic match on option text and value attribute.
          const items: OptionItem[] = options.map((o) => {
            const item: OptionItem = { text: o.text, disabled: o.disabled };
            if (o.valueAttr !== undefined) item.valueAttr = o.valueAttr;
            return item;
          });
          const preferred = ctx.dataType === 'title' && ctx.titleFromPersona !== undefined ? ctx.titleFromPersona : ctx.generated;
          const match = matchOption(items, preferred, ctx.dataType, { noFallback: true } satisfies MatchOptionOptions);
          if (match.kind === 'matched') chosen = options[match.index];
          if (!chosen) return Promise.resolve(skipped('option_not_found'));
        } else {
          // Edge-cases or a persona-less profile: an arbitrary available option, deterministically.
          chosen = available[freeChoiceIndex(ctx.seed, ctx.profileId, ctx.candidate.key, available.length)];
          if (!chosen) return Promise.resolve(skipped('disabled'));
        }
      } else {
        chosen = available[freeChoiceIndex(ctx.seed, ctx.profileId, ctx.candidate.key, available.length)];
        if (!chosen) return Promise.resolve(skipped('disabled'));
      }

      const result = setCheckedNative(chosen.element, true);
      if (result.canceled) {
        return Promise.resolve(unknown('write_unverified', 'Событие input/change отменено обработчиком страницы'));
      }
      const text = compactText(chosen.text, 80);
      return Promise.resolve(ok(text ? `Выбран вариант: ${text}` : undefined));
    } catch (error) {
      return Promise.resolve(unknown('write_failed', error instanceof Error ? error.message : undefined));
    }
  }
}
