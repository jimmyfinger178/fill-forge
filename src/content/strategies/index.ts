// Built-in fill strategies, registered in priority order.
// Adding a new control kind = adding a strategy here; the engine stays unchanged.
import { Registry } from '../../core/registry';
import type { DataType } from '../../shared/fields';
import type { Candidate } from '../model';
import type { FillStrategy } from '../strategy';
import { AriaComboboxStrategy } from './combobox';
import { CheckboxStrategy, NativeSelectStrategy } from './choices';
import { RadioStrategy } from './radio';
import { ContentEditableStrategy, TextareaStrategy, TextInputStrategy } from './text';

export function createStrategyRegistry(): Registry<FillStrategy> {
  const registry = new Registry<FillStrategy>();
  registry.register(new TextInputStrategy());
  registry.register(new TextareaStrategy());
  registry.register(new ContentEditableStrategy());
  registry.register(new CheckboxStrategy());
  registry.register(new NativeSelectStrategy());
  registry.register(new RadioStrategy());
  registry.register(new AriaComboboxStrategy());
  return registry;
}

export function findStrategy(registry: Registry<FillStrategy>, candidate: Candidate, dataType: DataType): FillStrategy | null {
  for (const strategy of registry.list()) {
    if (strategy.supports(candidate.descriptor, dataType)) return strategy;
  }
  return null;
}
