// Checkbox (consent) and native <select> strategies.
import type { DataType, FieldDescriptor } from '../../shared/fields';
import { matchOption, normalizeOptionText, type MatchOptionOptions, type OptionItem } from '../../core/options';
import type { FillOutcome, FillStrategy, StrategyContext } from '../strategy';
import { ok, skipped, unknown } from '../strategy';
import { checkCheckbox, selectOptionIndex } from '../dom/write';

export { normalizeOptionText };

export class CheckboxStrategy implements FillStrategy {
  readonly id = 'checkbox';

  supports(descriptor: FieldDescriptor, dataType: DataType): boolean {
    return descriptor.control === 'checkbox' && dataType === 'consent';
  }

  fill(ctx: StrategyContext): Promise<FillOutcome> {
    if (ctx.checked !== true) {
      return Promise.resolve(skipped('unsupported_control', ctx.ruleApplied === true ? 'Флажок не отмечен правилом' : 'Флажок не отмечен профилем'));
    }
    try {
      const result = checkCheckbox(ctx.candidate.element);
      if (!result.checked) {
        return Promise.resolve(unknown('write_unverified', 'Флажок не удалось отметить: обработчик страницы отменил клик'));
      }
      return Promise.resolve(ok());
    } catch (error) {
      return Promise.resolve(unknown('write_failed', error instanceof Error ? error.message : undefined));
    }
  }
}

export type SelectChoice =
  | { kind: 'matched'; index: number; text: string; /** True when the preferred value was unavailable and another real option was chosen. */ fallback: boolean }
  | { kind: 'no_options' }
  | { kind: 'not_found' };

/** Reads structural option data: visible text and the value attribute (never the `.value` property). */
function selectItems(select: Element): OptionItem[] {
  const options = Array.from((select as HTMLSelectElement).options ?? []);
  return options.map((option) => {
    const item: OptionItem = { text: option.textContent ?? '' };
    const raw = option.getAttribute('value');
    if (raw !== null) item.valueAttr = raw;
    if (option.disabled || option.hidden) item.disabled = true;
    return item;
  });
}

/**
 * Picks an option from a native <select> using option TEXT and the value attribute
 * via getAttribute. Placeholders — empty text, explicit value="", "(Select Card Type)",
 * "Select …", "Month"/"Day"/"Year" — are never chosen. Strict semantic types
 * (country, card brand, month/year/day, gender, title) return `not_found` instead of
 * guessing when no option matches.
 */
export function chooseSelectOption(
  select: Element,
  preferred: string | null,
  dataType: DataType,
  options: MatchOptionOptions = {},
): SelectChoice {
  const optionsList = Array.from((select as HTMLSelectElement).options ?? []);
  const items = selectItems(select);
  const match = matchOption(items, preferred, dataType, options);
  if (match.kind === 'no_options') return { kind: 'no_options' };
  if (match.kind === 'not_found') return { kind: 'not_found' };
  const option = optionsList[match.index];
  return {
    kind: 'matched',
    index: match.index,
    text: normalizeOptionText(option?.textContent ?? ''),
    fallback: match.fallback,
  };
}

export class NativeSelectStrategy implements FillStrategy {
  readonly id = 'native-select';

  supports(descriptor: FieldDescriptor, _dataType: DataType): boolean {
    return descriptor.control === 'select';
  }

  fill(ctx: StrategyContext): Promise<FillOutcome> {
    try {
      // A user rule must match an option exactly or semantically; it never falls back.
      const choice = chooseSelectOption(ctx.candidate.element, ctx.generated, ctx.dataType, { noFallback: ctx.ruleApplied === true });
      if (choice.kind === 'no_options') return Promise.resolve(skipped('no_options'));
      if (choice.kind === 'not_found') return Promise.resolve(skipped('option_not_found'));
      const result = selectOptionIndex(ctx.candidate.element, choice.index);
      if (result.canceled) {
        return Promise.resolve(unknown('write_unverified', 'Событие change отменено обработчиком страницы'));
      }
      if (choice.fallback) {
        return Promise.resolve(ok('Значение профиля отсутствует в списке — выбран доступный вариант'));
      }
      return Promise.resolve(ok());
    } catch (error) {
      return Promise.resolve(unknown('write_failed', error instanceof Error ? error.message : undefined));
    }
  }
}
