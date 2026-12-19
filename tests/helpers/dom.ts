// Shared test helpers: a DOM document with a configured "hostname" and engine invocation.
import { vi } from 'vitest';
import { createCatalog, type CoreCatalog } from '../../src/core/catalog';
import { fillPage, DEFAULT_ENGINE_TIMEOUTS } from '../../src/content/engine';
import { createStrategyRegistry } from '../../src/content/strategies/index';
import type { FillReport } from '../../src/shared/result';

export function freshDocument(html: string): Document {
  document.documentElement.innerHTML = html;
  document.documentElement.removeAttribute('hidden');
  return document;
}

export function body(html: string): HTMLElement {
  const root = document.createElement('div');
  root.id = 'test-root';
  root.innerHTML = html;
  document.body.appendChild(root);
  return root;
}

export function resetBody(): void {
  document.body.innerHTML = '';
  document.documentElement.removeAttribute('hidden');
  document.documentElement.removeAttribute('aria-hidden');
}

export interface RunOptions {
  profileId?: string;
  seed?: string;
  confirmed?: boolean;
  timeouts?: Partial<typeof DEFAULT_ENGINE_TIMEOUTS>;
  catalog?: CoreCatalog;
}

export async function runFill(html: string, options: RunOptions = {}): Promise<{ report: FillReport; root: HTMLElement }> {
  resetBody();
  const root = body(html);
  const report = await fillPage({
    doc: document,
    hostname: 'example.test',
    catalog: options.catalog ?? createCatalog(),
    strategies: createStrategyRegistry(),
    profileId: options.profileId ?? 'ru-valid',
    seed: options.seed ?? 'test-seed',
    isDomainConfirmed: () => options.confirmed ?? true,
    timeouts: { totalMs: 5000, ...(options.timeouts ?? {}) },
    silent: true,
  });
  return { report, root };
}

export function byName<T extends Element = HTMLInputElement>(name: string): T {
  const el = document.querySelector(`[name="${name}"]`);
  if (!el) throw new Error(`field ${name} not found`);
  return el as T;
}

export function reportFor(report: FillReport, name: string): FillReport['fields'][number] | undefined {
  return report.fields.find((f) => f.label === name || f.fieldKey.includes(name));
}

/** Makes `.value` access throw on the element: proves that the engine never reads field values. */
export function forbidValueReads(el: Element): void {
  Object.defineProperty(el, 'value', {
    configurable: true,
    get() {
      throw new Error('WRITE-ONLY VIOLATION: value was read');
    },
    set(_v: unknown) {
      throw new Error('value set through own property is not expected');
    },
  });
}

/** Replaces the element's value with an own accessor that only allows assignment. */
export function writeOnlyValueAccessor(el: Element, onWrite: (v: unknown) => void): void {
  Object.defineProperty(el, 'value', {
    configurable: true,
    get() {
      throw new Error('WRITE-ONLY VIOLATION: value was read');
    },
    set(v: unknown) {
      onWrite(v);
    },
  });
}

export const tick = (ms = 0): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export { vi };
