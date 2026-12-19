import { afterEach, describe, expect, it, vi } from 'vitest';
import { createCatalog } from '../src/core/catalog';
import type { FieldRule } from '../src/core/rules/model';
import { buildFieldSelector, startFieldPicker } from '../src/content/picker';
import { body, resetBody } from './helpers/dom';

const FORM = `
  <form>
    <label>Email <input name="email" type="email" /></label>
    <label>Телефон <input name="phone" type="tel" /></label>
    <label><input type="checkbox" name="agree" /> Согласен</label>
    <fieldset><legend>Способ связи</legend>
      <label><input type="radio" name="contact" value="mail" />Почта</label>
      <label><input type="radio" name="contact" value="phone" />Телефон</label>
    </fieldset>
    <label>Отключённое <input name="dis" type="text" disabled /></label>
  </form>
  <a id="link" href="#other">Ссылка</a>
`;

function pickerParts(host: HTMLElement): { shadow: ShadowRoot; panel: HTMLElement; hint: HTMLElement; buttons: HTMLButtonElement[] } {
  const shadow = host.shadowRoot as ShadowRoot;
  const panel = shadow.querySelector('[role="dialog"]') as HTMLElement;
  const hint = shadow.querySelector('[role="status"]') as HTMLElement;
  const buttons = Array.from(shadow.querySelectorAll('button')) as HTMLButtonElement[];
  return { shadow, panel, hint, buttons };
}

function fire(el: Element, type: string, init: Record<string, unknown> = {}): Event {
  const event = new (window as unknown as { Event: typeof Event }).Event(type, { bubbles: true, cancelable: true, composed: true, ...init });
  el.dispatchEvent(event);
  return event;
}

afterEach(() => {
  resetBody();
  document.querySelectorAll('[data-fillforge-ui]').forEach((el) => el.remove());
});

describe('picker: overlay and rule creation', () => {
  it('highlights the hovered field, intercepts clicks and no longer intercepts after dispose', () => {
    resetBody();
    const root = body(FORM);
    const email = root.querySelector('[name="email"]') as HTMLElement;
    email.getBoundingClientRect = () => ({ left: 100, top: 50, right: 300, bottom: 80, width: 200, height: 30, x: 100, y: 50, toJSON: () => ({}) }) as DOMRect;
    const link = root.querySelector('#link') as HTMLElement;
    const onLinkClick = vi.fn();
    link.addEventListener('click', onLinkClick);

    const saveRule = vi.fn(async (_rule: FieldRule) => ({ ok: true as const }));
    const picker = startFieldPicker({ doc: document, hostname: 'pick.test', catalog: createCatalog(), saveRule });
    expect(picker.host.getAttribute('data-fillforge-ui')).toBe('picker');
    const { shadow, hint, panel } = pickerParts(picker.host);
    expect(panel.style.display).toBe('none');
    expect(hint.textContent ?? '').toContain('Кликните по полю');
    expect(hint.textContent ?? '').toContain('Esc');

    // Hover: the highlight frame follows the field rectangle.
    fire(email, 'mousemove');
    const frame = shadow.querySelector('[aria-hidden="true"]') as HTMLElement;
    expect(frame.style.display).toBe('block');
    expect(frame.style.left).toBe('100px');
    expect(frame.style.top).toBe('50px');
    expect(frame.style.width).toBe('200px');
    expect(frame.style.height).toBe('30px');

    // A click on a link is swallowed while picking: nothing navigates.
    const linkEvent = new MouseEvent('click', { bubbles: true, cancelable: true, composed: true });
    link.dispatchEvent(linkEvent);
    expect(linkEvent.defaultPrevented).toBe(true);
    expect(onLinkClick).not.toHaveBeenCalled();
    expect(panel.style.display).toBe('none');

    picker.dispose();
    expect(document.querySelector('[data-fillforge-ui]')).toBeNull();
    // Listeners are cleaned up: the link works normally again.
    link.click();
    expect(onLinkClick).toHaveBeenCalledTimes(1);
  });

  it('shows the picked field label, saves a generator rule and shows a toast', async () => {
    resetBody();
    const root = body(FORM);
    const email = root.querySelector('[name="email"]') as HTMLElement;
    const saved: FieldRule[] = [];
    const picker = startFieldPicker({
      doc: document,
      hostname: 'pick.test',
      catalog: createCatalog(),
      saveRule: async (rule) => {
        saved.push(rule);
        return { ok: true };
      },
    });
    const { shadow, panel, hint } = pickerParts(picker.host);

    email.click();
    expect(panel.style.display).toBe('flex');
    expect(hint.style.display).toBe('none');
    const text = shadow.textContent ?? '';
    expect(text).toContain('Правило для поля');
    expect(text).toContain('Email');
    expect(text).toContain('pick.test · d:email');
    expect(text).toContain('Сохранить');
    expect(text).toContain('Отмена');

    const labelInput = shadow.querySelector('#ff-pick-label') as HTMLInputElement;
    expect(labelInput.value).toBe('Email');
    const genSelect = shadow.querySelector('#ff-pick-generator') as HTMLSelectElement;
    const optionTexts = Array.from(genSelect.options).map((o) => o.textContent ?? '');
    expect(optionTexts.some((t) => t.includes('ru:email'))).toBe(true);
    expect(optionTexts.every((t) => !/</.test(t))).toBe(true);

    // Overwrite the caption and pick a generator, then save.
    labelInput.value = 'Рабочий email';
    genSelect.value = 'ru:email';
    const saveBtn = Array.from(shadow.querySelectorAll('button')).find((b) => b.textContent === 'Сохранить') as HTMLButtonElement;
    saveBtn.click();
    await vi.waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0]).toEqual({
      fieldKey: 'd:email',
      selector: 'input[name="email"]',
      label: 'Рабочий email',
      mode: 'generator',
      generatorId: 'ru:email',
      enabled: true,
    });
    await vi.waitFor(() => expect((shadow.textContent ?? '')).toContain('сохранено'));
    expect(panel.style.display).toBe('none');
    picker.dispose();
  });

  it('saves a fixed value verbatim and validates fixed values for checkboxes', async () => {
    resetBody();
    const root = body(FORM);
    const root2 = root;
    const saved: FieldRule[] = [];
    const picker = startFieldPicker({
      doc: document,
      hostname: 'pick.test',
      catalog: createCatalog(),
      saveRule: async (rule) => {
        saved.push(rule);
        return { ok: true };
      },
    });
    const { shadow } = pickerParts(picker.host);
    (root2.querySelector('[name="email"]') as HTMLElement).click();
    const mode = shadow.querySelector('#ff-pick-mode') as HTMLSelectElement;
    mode.value = 'fixed';
    mode.dispatchEvent(new Event('change', { bubbles: true }));
    const fixedInput = shadow.querySelector('#ff-pick-value') as HTMLTextAreaElement;
    fixedInput.value = '  значение с пробелами  ';
    (Array.from(shadow.querySelectorAll('button')).find((b) => b.textContent === 'Сохранить') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0]?.mode).toBe('fixed');
    expect(saved[0]?.value).toBe('  значение с пробелами  ');
    picker.dispose();

    // Checkbox: a non-truthy fixed value is rejected with an explanation, a truthy one is saved.
    resetBody();
    const nextRoot = body(FORM);
    const saved2: FieldRule[] = [];
    const picker2 = startFieldPicker({
      doc: document,
      hostname: 'pick.test',
      catalog: createCatalog(),
      saveRule: async (rule) => {
        saved2.push(rule);
        return { ok: true };
      },
    });
    const parts = pickerParts(picker2.host);
    (nextRoot.querySelector('[name="agree"]') as HTMLElement).click();
    const mode2 = parts.shadow.querySelector('#ff-pick-mode') as HTMLSelectElement;
    mode2.value = 'fixed';
    mode2.dispatchEvent(new Event('change', { bubbles: true }));
    const value2 = parts.shadow.querySelector('#ff-pick-value') as HTMLTextAreaElement;
    value2.value = 'нет';
    const save2 = Array.from(parts.shadow.querySelectorAll('button')).find((b) => b.textContent === 'Сохранить') as HTMLButtonElement;
    save2.click();
    await vi.waitFor(() => expect(parts.shadow.textContent ?? '').toContain('true, 1, on, yes или да'));
    expect(saved2).toHaveLength(0);
    expect(parts.panel.style.display).toBe('flex');
    value2.value = 'да';
    save2.click();
    await vi.waitFor(() => expect(saved2).toHaveLength(1));
    picker2.dispose();
  });

  it('disables saving for a guarded field and explains why', () => {
    resetBody();
    const root = body(FORM);
    const picker = startFieldPicker({ doc: document, hostname: 'pick.test', catalog: createCatalog(), saveRule: async () => ({ ok: true }) });
    const { shadow } = pickerParts(picker.host);
    const dis = root.querySelector('[name="dis"]') as HTMLElement;
    dis.click();
    // jsdom does not dispatch activation clicks for disabled controls; real browsers do not either.
    if (pickerParts(picker.host).panel.style.display === 'none') dis.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, composed: true }));
    const saveBtn = Array.from(shadow.querySelectorAll('button')).find((b) => b.textContent === 'Сохранить') as HTMLButtonElement;
    expect(saveBtn.disabled).toBe(true);
    expect(shadow.textContent ?? '').toContain('Правило не сможет заполнить это поле: Поле отключено');
    picker.dispose();
  });

  it('handles a radio group as one candidate and closes on Esc', () => {
    resetBody();
    const root = body(FORM);
    const picker = startFieldPicker({ doc: document, hostname: 'pick.test', catalog: createCatalog(), saveRule: async () => ({ ok: true }) });
    const { shadow } = pickerParts(picker.host);
    (root.querySelector('input[value="phone"]') as HTMLElement).click();
    expect(shadow.textContent ?? '').toContain('d:contact');
    expect(shadow.textContent ?? '').toContain('Способ связи');
    expect((shadow.querySelector('#ff-pick-label') as HTMLInputElement).value).toBe('Способ связи');

    const esc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true, composed: true });
    document.dispatchEvent(esc);
    expect(esc.defaultPrevented).toBe(true);
    // First Esc returns from the panel to picking, the second closes the picker.
    expect(picker.host.isConnected).toBe(true);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true, composed: true }));
    expect(picker.host.isConnected).toBe(false);
  });

  it('can be restarted: the previous picker and its listeners are removed first', () => {
    resetBody();
    const root = body(FORM);
    const onEmailClick = vi.fn();
    const email = root.querySelector('[name="email"]') as HTMLElement;
    email.addEventListener('click', onEmailClick);
    const first = startFieldPicker({ doc: document, hostname: 'pick.test', catalog: createCatalog(), saveRule: async () => ({ ok: true }) });
    const second = startFieldPicker({ doc: document, hostname: 'pick.test', catalog: createCatalog(), saveRule: async () => ({ ok: true }) });
    expect(first.host.isConnected).toBe(false);
    expect(document.querySelectorAll('[data-fillforge-ui="picker"]')).toHaveLength(1);
    expect(second.host.isConnected).toBe(true);
    // Only the second picker is active: one interception, not two.
    const ev = new MouseEvent('click', { bubbles: true, cancelable: true, composed: true });
    email.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
    expect(onEmailClick).not.toHaveBeenCalled();
    second.dispose();
    email.click();
    expect(onEmailClick).toHaveBeenCalledTimes(1);
  });

  it('reports save failures and keeps the panel open', async () => {
    resetBody();
    const root = body(FORM);
    const picker = startFieldPicker({
      doc: document,
      hostname: 'pick.test',
      catalog: createCatalog(),
      saveRule: async () => ({ ok: false, message: 'Не удалось сохранить настройки расширения.' }),
    });
    const { shadow, panel } = pickerParts(picker.host);
    (root.querySelector('[name="email"]') as HTMLElement).click();
    const saveBtn = Array.from(shadow.querySelectorAll('button')).find((b) => b.textContent === 'Сохранить') as HTMLButtonElement;
    saveBtn.click();
    await vi.waitFor(() => expect(shadow.textContent ?? '').toContain('Не удалось сохранить настройки расширения.'));
    expect(panel.style.display).toBe('flex');
    expect(saveBtn.disabled).toBe(false);
    picker.dispose();
  });
});

describe('picker: selector builder', () => {
  it('prefers a unique name attribute, then an id, and gives up on ambiguous paths', () => {
    resetBody();
    const root = body(`
      <label>Email <input name="email" type="email" /></label>
      <input id="user_phone" />
      <div class="pair"><input /><input /></div>
      <a href="#">Не поле</a>
    `);
    const email = root.querySelector('[name="email"]') as Element;
    const phone = root.querySelector('#user_phone') as Element;
    expect(buildFieldSelector(email)).toBe('input[name="email"]');
    expect(buildFieldSelector(phone)).toBe('#user_phone');
    expect(buildFieldSelector(root.querySelector('a') as Element)).toBeUndefined();
    const inputs = Array.from(root.querySelectorAll('.pair input'));
    expect(inputs).toHaveLength(2);
    const second = buildFieldSelector(inputs[1] as Element);
    if (second !== undefined) {
      expect(root.querySelectorAll(second)).toHaveLength(1);
      expect(root.querySelectorAll(second)[0]).toBe(inputs[1]);
    }
  });
});
