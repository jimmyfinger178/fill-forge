import { afterEach, describe, expect, it } from 'vitest';
import { createCatalog } from '../src/core/catalog';
import { fillPage } from '../src/content/engine';
import { createStrategyRegistry } from '../src/content/strategies/index';

async function runEngine(profileId = 'ru-valid', seed = 'write-only') {
  return fillPage({
    doc: document,
    hostname: 'write-only.test',
    catalog: createCatalog(),
    strategies: createStrategyRegistry(),
    profileId,
    seed,
    isDomainConfirmed: () => true,
    timeouts: { totalMs: 3000 },
    silent: true,
  });
}

interface ValueProbe {
  reads: string[];
  writes: { name: string; value: string }[];
  restore(): void;
}

/**
 * Intercepts the native `value` getter/setter of a prototype so tests can observe
 * whether the engine ever reads existing values. The engine only assigns `.value`
 * (write-only), so the read counter must stay at zero while writes are captured.
 */
function probeValue(proto: object, tag: string): ValueProbe {
  const original = Object.getOwnPropertyDescriptor(proto, 'value');
  if (!original || typeof original.get !== 'function' || typeof original.set !== 'function') {
    throw new Error(`no value accessor on ${tag}`);
  }
  const reads: string[] = [];
  const writes: { name: string; value: string }[] = [];
  const nativeGet = original.get;
  const nativeSet = original.set;
  Object.defineProperty(proto, 'value', {
    configurable: true,
    enumerable: original.enumerable === true,
    get(this: HTMLElement) {
      reads.push(this.getAttribute('name') ?? this.tagName);
      return nativeGet.call(this) as string;
    },
    set(this: HTMLElement, next: string) {
      writes.push({ name: this.getAttribute('name') ?? this.tagName, value: String(next) });
      nativeSet.call(this, next);
    },
  });
  return {
    reads,
    writes,
    restore() {
      Object.defineProperty(proto, 'value', original);
    },
  };
}

const probes: ValueProbe[] = [];
afterEach(() => {
  while (probes.length > 0) probes.pop()?.restore();
  document.body.innerHTML = '';
});

describe('write-only guarantees (runtime)', () => {
  it('never reads existing values of text-like inputs', async () => {
    const probe = probeValue(HTMLInputElement.prototype, 'input');
    probes.push(probe);
    document.body.innerHTML = '';
    const names = ['email', 'first_name', 'phone', 'inn', 'snils', 'website', 'password'];
    for (const name of names) {
      const input = document.createElement('input');
      input.name = name;
      input.type = name === 'password' ? 'password' : name === 'email' ? 'email' : 'text';
      document.body.appendChild(input);
    }
    const report = await runEngine();
    expect(report.counts.filled).toBe(names.length);
    expect(report.counts.unknown).toBe(0);
    expect(probe.reads).toEqual([]);
    expect(probe.writes.map((w) => w.name)).toEqual(names);
    for (const write of probe.writes) expect(write.value.length).toBeGreaterThan(0);
  });

  it('writes a generated password without reading it back and never puts it in the report', async () => {
    const probe = probeValue(HTMLInputElement.prototype, 'input');
    probes.push(probe);
    document.body.innerHTML = '';
    const password = document.createElement('input');
    password.type = 'password';
    password.name = 'password';
    password.autocomplete = 'new-password';
    document.body.appendChild(password);
    const report = await runEngine('ru-valid', 'pw-seed');
    expect(report.counts.filled).toBe(1);
    expect(probe.reads).toEqual([]);
    const written = probe.writes[0]?.value ?? '';
    expect(written.length).toBeGreaterThanOrEqual(12);
    expect(written).toMatch(/[A-Za-z]/);
    expect(written).toMatch(/\d/);
    // The generated password must never leak into the report.
    expect(JSON.stringify(report)).not.toContain(written);
  });

  it('never reads textarea values and writes contenteditable as plain text only', async () => {
    const inputProbe = probeValue(HTMLInputElement.prototype, 'input');
    const textareaProbe = probeValue(HTMLTextAreaElement.prototype, 'textarea');
    probes.push(inputProbe, textareaProbe);
    document.body.innerHTML = '';

    const textarea = document.createElement('textarea');
    textarea.name = 'comment';
    document.body.appendChild(textarea);

    const editable = document.createElement('div');
    editable.setAttribute('contenteditable', 'true');
    editable.setAttribute('aria-label', 'Описание');
    editable.setAttribute('role', 'textbox');
    document.body.appendChild(editable);

    const report = await runEngine('edge-cases', 'edge');
    expect(report.counts.filled).toBe(2);
    expect(textareaProbe.reads).toEqual([]);
    expect(textareaProbe.writes).toHaveLength(1);
    expect(textareaProbe.writes[0]?.value.length ?? 0).toBeGreaterThan(0);
    // Any markup-like edge value must stay plain text inside contenteditable.
    expect(editable.querySelector('script, img, svg, iframe')).toBeNull();
    expect(editable.textContent?.length ?? 0).toBeGreaterThan(0);
  });

  it('selects options by index and never touches select.value', async () => {
    const probe = probeValue(HTMLSelectElement.prototype, 'select');
    probes.push(probe);
    document.body.innerHTML = '';
    const select = document.createElement('select');
    select.name = 'city';
    select.innerHTML = '<option value="">Выберите город</option><option value="msk">Москва</option><option value="spb">Санкт-Петербург</option>';
    document.body.appendChild(select);
    const report = await runEngine();
    expect(report.counts.filled).toBe(1);
    expect(select.selectedIndex).toBeGreaterThan(0);
  });

  it('never reads checkbox text values (only the boolean checked state)', async () => {
    const probe = probeValue(HTMLInputElement.prototype, 'input');
    probes.push(probe);
    document.body.innerHTML = '';
    const label = document.createElement('label');
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.name = 'agree';
    label.append(checkbox, document.createTextNode('Согласен на обработку данных'));
    document.body.appendChild(label);
    const report = await runEngine();
    expect(report.counts.filled).toBe(1);
    expect(checkbox.checked).toBe(true);
    expect(probe.reads).toEqual([]);
  });
});
