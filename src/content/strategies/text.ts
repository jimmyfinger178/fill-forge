// Text-like strategies: input[type=text|email|tel|url|password|number|date|...], textarea, contenteditable.
import type { DataType, FieldDescriptor } from '../../shared/fields';
import type { FillStrategy, FillOutcome, StrategyContext } from '../strategy';
import { ok, skipped, unknown } from '../strategy';
import { writeContentEditableValue, writeInputValue } from '../dom/write';
import { isClickRefused } from '../dom/safe-click';

function writeOutcome(result: { canceled: boolean }, detailNote?: string): FillOutcome {
  if (result.canceled) {
    return unknown('write_unverified', 'Событие input/change отменено обработчиком страницы');
  }
  return ok(detailNote);
}

export class TextInputStrategy implements FillStrategy {
  readonly id = 'text-input';

  supports(descriptor: FieldDescriptor, dataType: DataType): boolean {
    if (descriptor.control !== 'input') return false;
    return dataType !== 'consent';
  }

  fill(ctx: StrategyContext): Promise<FillOutcome> {
    if (ctx.generated === null) {
      return Promise.resolve(skipped('no_options', 'Для этого поля не сгенерировано значение'));
    }
    // Never write into anything that resolves to a submit control.
    if (isClickRefused(ctx.candidate.element) && ctx.candidate.element.tagName === 'INPUT') {
      return Promise.resolve(skipped('submit_control'));
    }
    try {
      const result = writeInputValue(ctx.candidate.element, ctx.generated);
      return Promise.resolve(writeOutcome(result));
    } catch (error) {
      return Promise.resolve(unknown('write_failed', error instanceof Error ? error.message : undefined));
    }
  }
}

export class TextareaStrategy implements FillStrategy {
  readonly id = 'textarea';

  supports(descriptor: FieldDescriptor, _dataType: DataType): boolean {
    return descriptor.control === 'textarea';
  }

  fill(ctx: StrategyContext): Promise<FillOutcome> {
    if (ctx.generated === null) return Promise.resolve(skipped('no_options'));
    try {
      const result = writeInputValue(ctx.candidate.element, ctx.generated);
      return Promise.resolve(writeOutcome(result));
    } catch (error) {
      return Promise.resolve(unknown('write_failed', error instanceof Error ? error.message : undefined));
    }
  }
}

export class ContentEditableStrategy implements FillStrategy {
  readonly id = 'contenteditable';

  supports(descriptor: FieldDescriptor, _dataType: DataType): boolean {
    return descriptor.control === 'contenteditable';
  }

  fill(ctx: StrategyContext): Promise<FillOutcome> {
    if (ctx.generated === null) return Promise.resolve(skipped('no_options'));
    try {
      const result = writeContentEditableValue(ctx.candidate.element, ctx.generated);
      return Promise.resolve(writeOutcome(result, 'Записано как обычный текст (без HTML-разметки)'));
    } catch (error) {
      return Promise.resolve(unknown('write_failed', error instanceof Error ? error.message : undefined));
    }
  }
}
