// Checkbox (consent) and native <select> strategies.
import type { DataType, FieldDescriptor } from '../../shared/fields';
import type { FillOutcome, FillStrategy, StrategyContext } from '../strategy';
import { ok, skipped, unknown } from '../strategy';
import { checkCheckbox, selectOptionIndex } from '../dom/write';

export class CheckboxStrategy implements FillStrategy {
  readonly id = 'checkbox';

  supports(descriptor: FieldDescriptor, dataType: DataType): boolean {
    return descriptor.control === 'checkbox' && dataType === 'consent';
  }

  fill(ctx: StrategyContext): Promise<FillOutcome> {
    if (ctx.checked !== true) return Promise.resolve(skipped('unsupported_control', 'Флажок не отмечен профилем'));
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

export interface SelectChoice {
  index: number;
  text: string;
  /** True when the preferred value was unavailable and another real option was chosen. */
  fallback: boolean;
}

export function normalizeOptionText(text: string): string {
  return text.replace(/\s+/g, ' ').trim().toLowerCase();
}

/**
 * Picks an option from a native <select> using option TEXT (and the value attribute
 * via getAttribute, never the `.value` property). Placeholders — empty text, or an
 * explicit value="" — are skipped. Returns null when there is nothing to choose.
 */
export function chooseSelectOption(select: Element, preferred: string | null): SelectChoice | null {
  const options = Array.from((select as HTMLSelectElement).options ?? []);
  const usable: { index: number; text: string; raw: string }[] = [];
  options.forEach((option, index) => {
    if (option.disabled || option.hidden) return;
    const raw = (option.getAttribute('value') ?? '').trim();
    const text = normalizeOptionText(option.textContent ?? '');
    if (text === '') return;
    if (option.hasAttribute('value') && raw === '') return; // explicit placeholder
    usable.push({ index, text, raw: raw.toLowerCase() });
  });
  if (usable.length === 0) return null;

  if (preferred) {
    const target = normalizeOptionText(preferred);
    const exact = usable.find((o) => o.text === target || o.raw === target);
    if (exact) return { index: exact.index, text: exact.text, fallback: false };
    const firstWord = target.split(' ')[0] ?? target;
    const partial = usable.find((o) => o.text.includes(target) || (firstWord.length >= 3 && o.text.includes(firstWord)));
    if (partial) return { index: partial.index, text: partial.text, fallback: false };
    // The preferred value is not offered: choose a real available option and say so honestly.
    const first = usable[0];
    return first ? { index: first.index, text: first.text, fallback: true } : null;
  }

  const first = usable[0];
  return first ? { index: first.index, text: first.text, fallback: false } : null;
}

export class NativeSelectStrategy implements FillStrategy {
  readonly id = 'native-select';

  supports(descriptor: FieldDescriptor, _dataType: DataType): boolean {
    return descriptor.control === 'select';
  }

  fill(ctx: StrategyContext): Promise<FillOutcome> {
    try {
      const choice = chooseSelectOption(ctx.candidate.element, ctx.generated);
      if (!choice) return Promise.resolve(skipped('no_options'));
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
