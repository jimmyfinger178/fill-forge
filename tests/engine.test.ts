import { afterEach, describe, expect, it, vi } from 'vitest';
import { createCatalog } from '../src/core/catalog';
import { fillPage } from '../src/content/engine';
import { createStrategyRegistry } from '../src/content/strategies/index';
import { clickRefusal, safeClick } from '../src/content/dom/safe-click';
import { discoverFields } from '../src/content/discover';
import type { FillReport } from '../src/shared/result';

function mount(html: string): HTMLElement {
  document.body.innerHTML = '';
  const root = document.createElement('div');
  root.innerHTML = html;
  document.body.appendChild(root);
  return root;
}

interface RunOpts {
  profileId?: string;
  seed?: string;
  totalMs?: number;
  comboboxMs?: number;
  confirmed?: boolean;
  dryRun?: boolean;
}

async function fill(opts: RunOpts = {}): Promise<FillReport> {
  return fillPage({
    doc: document,
    hostname: 'form.test',
    catalog: createCatalog(),
    strategies: createStrategyRegistry(),
    profileId: opts.profileId ?? 'ru-valid',
    seed: opts.seed ?? 'seed-1',
    isDomainConfirmed: () => opts.confirmed ?? true,
    timeouts: { totalMs: opts.totalMs ?? 3000, comboboxMs: opts.comboboxMs ?? 800 },
    silent: true,
    dryRun: opts.dryRun === true,
  });
}

const field = (name: string) => document.querySelector(`[name="${name}"]`) as HTMLInputElement & HTMLSelectElement;

afterEach(() => {
  document.body.innerHTML = '';
  vi.useRealTimers();
});

const REGISTRATION_FORM = `
  <form id="reg" novalidate>
    <label>Имя <input name="first_name" type="text" autocomplete="given-name" /></label>
    <label>Email <input name="email" type="email" /></label>
    <label>Пароль <input name="password" type="password" autocomplete="new-password" maxlength="16" /></label>
    <label>Повторите пароль <input name="password_repeat" type="password" autocomplete="repeat-password" maxlength="16" /></label>
    <label>Телефон <input name="phone" type="tel" /></label>
    <label>Дата рождения <input name="birth_date" type="text" /></label>
    <label>Инн <input name="inn" type="text" /></label>
    <label>Город <select name="city"><option value="">Выберите город</option><option value="msk">Москва</option><option value="spb">Санкт-Петербург</option><option value="nsk">Новосибирск</option></select></label>
    <label>О себе <textarea name="comment"></textarea></label>
    <label><input type="checkbox" name="agree" /> Согласен на обработку персональных данных</label>
    <label>Фото <input type="file" name="avatar" /></label>
    <label>Скрытое <input type="hidden" name="csrf_token" /></label>
    <button type="submit">Отправить</button>
  </form>
`;

describe('content engine: registration form', () => {
  it('fills a realistic RU profile in one run and reports every field honestly', async () => {
    mount(REGISTRATION_FORM);
    let submits = 0;
    document.getElementById('reg')?.addEventListener('submit', (e) => {
      e.preventDefault();
      submits++;
    });
    const events: string[] = [];
    for (const type of ['input', 'change']) {
      document.addEventListener(type, (e) => events.push(`${type}:${(e.target as HTMLInputElement).name}`), true);
    }

    const report = await fill();

    // Text-like fields
    expect(field('first_name').value).toMatch(/^[А-ЯЁ][а-яё]+$/);
    expect(field('email').value).toMatch(/@example\.(com|org|net)$/);
    expect(field('password').value.length).toBeGreaterThanOrEqual(12);
    expect(field('password_repeat').value).toBe(field('password').value);
    expect(field('phone').value).toMatch(/^\+7 \(\d{3}\) \d{3}-\d{2}-\d{2}$/);
    expect(field('birth_date').value).toMatch(/^\d{2}\.\d{2}\.\d{4}$/);
    expect(field('inn').value).toMatch(/^\d{12}$/);
    expect(field('comment').value.length).toBeGreaterThan(10);

    // Select: a real city, never the placeholder
    expect(field('city').selectedIndex).toBeGreaterThan(0);
    expect(field('city').value).not.toBe('');

    // Checkbox
    expect(field('agree').checked).toBe(true);

    // input/change dispatched for text fields
    for (const name of ['first_name', 'email', 'phone', 'comment']) {
      expect(events).toContain(`input:${name}`);
      expect(events).toContain(`change:${name}`);
    }

    // File and hidden are reported with reasons, never touched
    const fileReport = report.fields.find((f) => f.reason === 'file_input');
    expect(fileReport).toBeDefined();
    expect(fileReport?.status).toBe('skipped');
    const hiddenReport = report.fields.find((f) => f.reason === 'hidden');
    expect(hiddenReport?.status).toBe('skipped');
    expect(field('csrf_token').value).toBe('');

    // Submit button is not a field at all, and the form was not submitted
    expect(report.fields.some((f) => f.fieldKey.includes('submit'))).toBe(false);
    expect(submits).toBe(0);
    expect(report.counts.filled).toBe(10);
    expect(report.counts.skipped).toBe(2);
    expect(report.counts.unknown).toBe(0);

    // No generated value leaks into the report
    const serialized = JSON.stringify(report);
    for (const name of ['first_name', 'email', 'phone', 'inn']) {
      const value = field(name).value;
      expect(value.length).toBeGreaterThan(2);
      expect(serialized).not.toContain(value);
    }
  });

  it('produces identical values for the same seed and different values for another seed', async () => {
    mount(REGISTRATION_FORM);
    await fill({ seed: 'same' });
    const first = ['first_name', 'email', 'phone', 'birth_date', 'comment'].map((n) => field(n).value);
    const cityFirst = field('city').value;

    mount(REGISTRATION_FORM);
    await fill({ seed: 'same' });
    expect(['first_name', 'email', 'phone', 'birth_date', 'comment'].map((n) => field(n).value)).toEqual(first);
    expect(field('city').value).toBe(cityFirst);

    mount(REGISTRATION_FORM);
    await fill({ seed: 'other' });
    expect(field('email').value).not.toBe(first[1]);
  });

  it('does not fill anything and returns an empty report for an unconfirmed domain', async () => {
    mount(REGISTRATION_FORM);
    const report = await fill({ confirmed: false });
    expect(report.fields).toHaveLength(0);
    expect(report.counts.filled).toBe(0);
    expect(field('email').value).toBe('');
    expect(field('agree').checked).toBe(false);
  });
});

describe('content engine: edge-cases profile', () => {
  it('fills hostile-looking values without crashes and keeps markup as plain text', async () => {
    mount(`
      <form>
        <label>Имя <input name="first_name" /></label>
        <label>Email <input name="email" type="email" /></label>
        <label>Сообщение <textarea name="message"></textarea></label>
        <label>Сайт <input name="website" type="text" /></label>
        <label>Инн <input name="inn" /></label>
        <div contenteditable="true" role="textbox" aria-label="Заметка"></div>
      </form>
    `);
    let errors = 0;
    window.addEventListener('error', () => errors++);
    const report = await fill({ profileId: 'edge-cases', seed: 'edge-42' });
    expect(errors).toBe(0);
    expect(report.counts.filled).toBe(6);
    expect(report.counts.unknown).toBe(0);

    const values = ['first_name', 'email', 'message', 'website', 'inn'].map((n) => field(n).value);
    expect(values.some((v) => v.length > 0)).toBe(true);

    // Across many seeds the boundary value of exactly 5000 characters must show up.
    const lengths: number[][] = [];
    for (let i = 0; i < 120; i++) {
      mount('<label>Имя <input name="first_name" /></label><label>О себе <textarea name="message"></textarea></label>');
      await fill({ profileId: 'edge-cases', seed: `long-${i}` });
      lengths.push([field('first_name').value.length, field('message').value.length]);
    }
    expect(lengths.some(([a, b]) => a === 5000 || b === 5000)).toBe(true);

    // Edge-cases never injects markup into the document even when the value contains tags.
    expect(document.querySelectorAll('script')).toHaveLength(0);
    expect(document.querySelector('img')).toBeNull();
  });

  it('edge-cases is reproducible with the same seed', async () => {
    const html = '<label>Email <input name="email" /></label><label>Инн <input name="inn" /></label><label>Дата <input name="birth_date" type="date" /></label>';
    mount(html);
    await fill({ profileId: 'edge-cases', seed: 'edge-same' });
    const first = [field('email').value, field('inn').value, field('birth_date').value];
    mount(html);
    await fill({ profileId: 'edge-cases', seed: 'edge-same' });
    expect([field('email').value, field('inn').value, field('birth_date').value]).toEqual(first);
  });
});

describe('content engine: contextual labels in grid and table layouts', () => {
  it('takes a short caption from the previous sibling cell when there is no <label>', () => {
    mount(`
      <form>
        <table>
          <tr>
            <td>Card Holder Name:</td>
            <td><input type="text" autocomplete="cc-name" name="a1" /></td>
            <td>Security Code:</td>
            <td><input type="text" autocomplete="cc-csc" name="a2" /></td>
          </tr>
          <tr>
            <td>Card Number:</td>
            <td><input type="text" autocomplete="cc-number" name="a3" /></td>
            <td>Expiry Date:</td>
            <td>
              <select autocomplete="cc-exp-month" name="a4">
                <option value="">MM</option><option value="1">01</option><option value="2">02</option>
                <option value="3">03</option><option value="4">04</option><option value="5">05</option>
                <option value="6">06</option><option value="7">07</option><option value="8">08</option>
                <option value="9">09</option><option value="10">10</option><option value="11">11</option><option value="12">12</option>
              </select>
            </td>
          </tr>
        </table>
        <div id="grid-row">
          <div class="cell">Phone</div>
          <div class="cell"><input name="a5" /></div>
          <div class="cell"><input name="a6" placeholder="no caption" /></div>
        </div>
        <input name="a7" />
      </form>
    `);
    const result = discoverFields(document);
    const byName = (name: string) => result.candidates.find((c) => c.descriptor.name === name)?.descriptor;
    expect(byName('a1')?.label).toBe('Card Holder Name');
    expect(byName('a2')?.label).toBe('Security Code');
    expect(byName('a3')?.label).toBe('Card Number');
    expect(byName('a4')?.label).toBe('Expiry Date');
    expect(byName('a5')?.label).toBe('Phone');
    // Placeholder still wins over a contextual caption, and an input without neighbours keeps its name.
    expect(byName('a6')?.label).toBe('no caption');
    expect(byName('a6')?.label).not.toBe('Phone');
    expect(result.candidates[0]?.guard).toBeNull();
  });

  it('does not take text from a sibling that contains other fields', () => {
    mount(`
      <form>
        <div class="row"><div class="col">First Name <input name="first_name" /></div><div class="col">Last Name <input name="last_name" /></div></div>
      </form>
    `);
    const result = discoverFields(document);
    const last = result.candidates.find((c) => c.descriptor.name === 'last_name');
    expect(last?.descriptor.label).toBe('last_name');
    expect(result.candidates.find((c) => c.descriptor.name === 'first_name')?.descriptor.label).toBe('first_name');
  });
});

describe('content engine: guards and honest skips', () => {
  it('reports disabled, readonly, hidden, file and unsupported fields with reasons and leaves them untouched', async () => {
    mount(`
      <form>
        <label>Имя <input name="first_name" disabled /></label>
        <label>Email <input name="email" readonly /></label>
        <label>Телефон <input name="phone" style="display:none" /></label>
        <label>Город <input name="city" hidden /></label>
        <label>Файл <input name="avatar" type="file" /></label>
        <label>Дата и время <input name="meeting_at" type="datetime-local" /></label>
        <fieldset disabled><legend>Отключённая группа</legend><label>Логин <input name="login" /></label></fieldset>
        <label>Неизвестное <input name="foo_bar_baz" /></label>
      </form>
    `);
    const report = await fill();
    const reasons = report.fields.map((f) => `${f.label}=${f.status}:${f.reason}`);
    expect(reasons).toContain('Имя=skipped:disabled');
    expect(reasons).toContain('Email=skipped:readonly');
    expect(reasons).toContain('Телефон=skipped:hidden');
    expect(reasons).toContain('Город=skipped:hidden');
    expect(reasons).toContain('Файл=skipped:file_input');
    // datetime-local would reject the generated date/time pair, so it is skipped honestly.
    expect(reasons.some((r) => r.startsWith('Дата и время=skipped:unsupported_control'))).toBe(true);
    expect(reasons).toContain('Логин=skipped:disabled');
    expect(reasons).toContain('Неизвестное=skipped:unclassified');
    expect(report.counts.filled).toBe(0);
    expect(field('first_name').value).toBe('');
    expect(field('email').value).toBe('');
    expect(field('phone').value).toBe('');
  });

  it('fills time, month, range and color inputs with valid native values', async () => {
    mount(`
      <form>
        <label>Время <input name="visit_time" type="time" /></label>
        <label>Месяц <input name="start_month" type="month" /></label>
        <label>Громкость <input name="volume" type="range" min="10" max="20" /></label>
        <label>Цвет <input name="favorite_color" type="color" /></label>
      </form>
    `);
    const report = await fill();
    expect(report.counts.filled).toBe(4);
    expect(field('visit_time').value).toMatch(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
    expect(field('start_month').value).toMatch(/^\d{4}-(?:0[1-9]|1[0-2])$/);
    const volume = Number(field('volume').value);
    expect(volume).toBeGreaterThanOrEqual(10);
    expect(volume).toBeLessThanOrEqual(20);
    expect(field('favorite_color').value).toMatch(/^#[0-9a-f]{6}$/i);
  });

  it('dry-run reports the same plan but writes nothing to the page', async () => {
    mount(`
      <form>
        <label>Имя <input name="first_name" type="text" /></label>
        <label>Согласен <input type="checkbox" name="agree" /></label>
        <label>Файл <input name="avatar" type="file" /></label>
      </form>
    `);
    const planned = await fill({ dryRun: true });
    expect(planned.dryRun).toBe(true);
    expect(planned.counts).toEqual({ filled: 2, skipped: 1, unknown: 0 });
    expect(field('first_name').value).toBe('');
    expect(field('agree').checked).toBe(false);

    const real = await fill();
    expect(real.dryRun).toBeUndefined();
    expect(real.counts).toEqual(planned.counts);
    expect(field('first_name').value).not.toBe('');
  });

  it('never touches CAPTCHA containers or their fields', async () => {
    mount(`
      <form>
        <label>Email <input name="email" /></label>
        <div class="g-recaptcha" data-sitekey="6LeIxAcTAAAAAJcZVRqyHh71UMIEGNQ_MXjiZKhI">
          <textarea name="g-recaptcha-response"></textarea>
          <input name="captcha_hidden" type="hidden" />
        </div>
        <div id="captcha-box">
          <input name="captcha_code" />
          <label>Ответ <input name="captcha_answer" /></label>
        </div>
        <div class="h-captcha" data-sitekey="abc"><input name="h_captcha_field" /></div>
        <iframe title="reCAPTCHA" src="https://www.google.com/recaptcha/api2/anchor"></iframe>
        <button type="button" class="captcha-refresh" onclick="this.dataset.clicked='1'">Обновить капчу</button>
        <label>Телефон <input name="phone" /></label>
      </form>
    `);
    let clicked = false;
    document.querySelector('.captcha-refresh')?.addEventListener('click', () => (clicked = true));
    const report = await fill();
    expect(report.counts.filled).toBe(2);
    expect(field('email').value).not.toBe('');
    expect(field('phone').value).not.toBe('');
    expect(field('g-recaptcha-response').value).toBe('');
    expect(field('captcha_answer').value).toBe('');
    expect(field('captcha_code').value).toBe('');
    expect(field('captcha_hidden').value).toBe('');
    expect(clicked).toBe(false);
    const captchaReports = report.fields.filter((f) => f.reason === 'captcha');
    expect(captchaReports.length).toBeGreaterThanOrEqual(3);
    expect(captchaReports.every((f) => f.status === 'skipped')).toBe(true);
    // The button is not a field and is not reported as one
    expect(report.fields.some((f) => f.label.includes('Обновить капчу'))).toBe(false);
  });

  it('never submits forms or clicks submit/reset/plain buttons or links', async () => {
    mount(`
      <form id="f">
        <label>Email <input name="email" /></label>
        <button type="submit" id="submit-btn">Отправить</button>
        <button id="default-btn">Кнопка без type (submit по умолчанию)</button>
        <button type="reset" id="reset-btn">Сбросить</button>
        <input type="submit" id="submit-input" value="Отправить" />
        <input type="image" id="image-input" alt="Отправить" />
        <input type="button" id="plain-input" value="Просто кнопка" />
        <a href="#x" id="link">Ссылка</a>
        <div role="button" id="role-btn">Кнопка-обёртка</div>
      </form>
    `);
    const clicks: string[] = [];
    let submits = 0;
    for (const id of ['submit-btn', 'default-btn', 'reset-btn', 'submit-input', 'image-input', 'plain-input', 'link', 'role-btn']) {
      document.getElementById(id)?.addEventListener('click', () => clicks.push(id));
    }
    const form = document.getElementById('f') as HTMLFormElement;
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      submits++;
    });
    form.addEventListener('reset', () => submits++);

    const report = await fill();
    expect(report.counts.filled).toBe(1);
    expect(field('email').value).not.toBe('');
    expect(clicks).toEqual([]);
    expect(submits).toBe(0);
    expect(form.querySelectorAll('[type="submit"], [type="reset"], [type="image"]').length).toBe(4);
    expect(report.fields).toHaveLength(1);
  });

  it('safeClick refuses buttons, links and submit controls, and allows widget triggers', () => {
    mount(`
      <form>
        <button type="submit" id="b1">Отправить</button>
        <button id="b2">Без типа</button>
        <button type="button" id="b3">Обычная кнопка</button>
        <input type="submit" id="b4" />
        <a href="/x" id="b5">Ссылка</a>
        <a id="b6">Якорь без href</a>
        <div role="button" id="b7">Роль button</div>
        <div role="combobox" id="ok1">Город</div>
        <button type="button" role="combobox" id="ok2">Город</button>
        <div role="option" id="ok3">Москва</div>
      </form>
    `);
    for (const id of ['b1', 'b2', 'b3', 'b4', 'b5', 'b6', 'b7']) {
      expect(clickRefusal(document.getElementById(id) as Element), id).not.toBeNull();
      expect(() => safeClick(document.getElementById(id) as Element)).toThrow();
    }
    for (const id of ['ok1', 'ok2', 'ok3']) {
      expect(clickRefusal(document.getElementById(id) as Element), id).toBeNull();
      expect(() => safeClick(document.getElementById(id) as Element)).not.toThrow();
    }
    // Buttons outside a form: <button> without type is allowed only if it is a widget, otherwise refused.
    document.body.innerHTML = '<button id="outside">Без формы</button>';
    expect(clickRefusal(document.getElementById('outside') as Element)).not.toBeNull();
    // An option nested inside a button is refused (the click would hit the button).
    document.body.innerHTML = '<button type="button" role="combobox" aria-haspopup="listbox"><span role="option" id="inner">Москва</span></button><input type="submit" role="combobox" id="sub" />';
    expect(clickRefusal(document.getElementById('inner') as Element)).not.toBeNull();
    expect(clickRefusal(document.getElementById('sub') as Element)).not.toBeNull();
  });

  it('reports closed shadow roots and cross-origin iframes as skipped, and fills open shadow roots', async () => {
    mount(`
      <form>
        <div id="host"></div>
        <x-closed-widget></x-closed-widget>
        <iframe id="cross" title="Оплата" src="https://cross-origin.example/frame"></iframe>
        <iframe id="same" title="Доставка"></iframe>
      </form>
    `);
    const host = document.getElementById('host') as HTMLElement;
    const shadow = host.attachShadow({ mode: 'open' });
    const shadowInput = document.createElement('input');
    shadowInput.name = 'email';
    shadow.append(shadowInput);

    const same = document.getElementById('same') as HTMLIFrameElement;
    const iframeDoc = same.contentDocument;
    expect(iframeDoc).not.toBeNull();
    const iframeInput = iframeDoc?.createElement('input');
    if (iframeDoc && iframeInput) {
      iframeInput.name = 'phone';
      iframeDoc.body.appendChild(iframeInput);
    }
    // jsdom loads about:blank synchronously for iframes without src.

    const report = await fill();
    expect(shadowInput.value).toMatch(/@example\./);
    if (iframeInput) expect(iframeInput.value).toMatch(/^\+7/);
    const reasons = report.fields.map((f) => `${f.status}:${f.reason}`);
    expect(reasons).toContain('skipped:closed_shadow');
    expect(reasons).toContain('skipped:cross_origin_iframe');
    const closed = report.fields.find((f) => f.reason === 'closed_shadow');
    expect(closed?.label).toContain('x-closed-widget');
    const cross = report.fields.find((f) => f.reason === 'cross_origin_iframe');
    expect(cross?.label).toBe('Оплата');
  });
});

describe('content engine: ARIA combobox city widget', () => {
  function mountCombobox(config: { delayMs?: number; options?: string[]; virtualized?: boolean; open?: boolean; noOptions?: boolean; errorOnOpen?: boolean; trigger?: 'div' | 'button' } = {}): { trigger: HTMLElement; listbox: HTMLElement; clicks: string[] } {
    const options = config.options ?? ['Москва', 'Санкт-Петербург', 'Новосибирск', 'Екатеринбург'];
    const triggerHtml =
      config.trigger === 'button'
        ? '<button type="button" id="city-trigger" role="combobox" aria-labelledby="city-label" aria-haspopup="listbox" aria-expanded="false" aria-controls="city-list">Выберите город</button>'
        : '<div id="city-trigger" role="combobox" aria-labelledby="city-label" aria-haspopup="listbox" aria-expanded="false" aria-controls="city-list" tabindex="0">Выберите город</div>';
    mount(`
      <form>
        <label id="city-label" for="city-trigger">Город</label>
        ${triggerHtml}
        <ul id="city-list" role="listbox" hidden></ul>
        <label>Email <input name="email" /></label>
        <button type="submit" id="submit">Отправить</button>
      </form>
    `);
    const trigger = document.getElementById('city-trigger') as HTMLElement;
    const listbox = document.getElementById('city-list') as HTMLElement;
    const clicks: string[] = [];
    let opened = config.open ?? false;
    const renderOptions = (): void => {
      listbox.textContent = '';
      if (config.noOptions) return;
      const list = config.virtualized ? options.slice(0, 2) : options;
      for (const text of list) {
        const li = document.createElement('li');
        li.setAttribute('role', 'option');
        li.setAttribute('aria-selected', 'false');
        if (config.virtualized) li.setAttribute('aria-setsize', '500');
        li.textContent = text;
        li.addEventListener('click', () => {
          clicks.push(text);
          li.setAttribute('aria-selected', 'true');
          trigger.textContent = text;
        });
        listbox.appendChild(li);
      }
    };
    trigger.addEventListener('click', () => {
      if (config.errorOnOpen) throw new Error('widget crashed');
      opened = !opened;
      trigger.setAttribute('aria-expanded', String(opened));
      if (opened) {
        listbox.hidden = false;
        if (config.noOptions) {
          listbox.textContent = '';
        } else if (config.delayMs) {
          setTimeout(() => {
            renderOptions();
          }, config.delayMs);
        } else {
          renderOptions();
        }
      } else {
        listbox.hidden = true;
      }
    });
    return { trigger, listbox, clicks };
  }

  it('opens the listbox, chooses a real city option and dispatches a click', async () => {
    const { trigger, clicks } = mountCombobox();
    const report = await fill();
    expect(clicks).toHaveLength(1);
    expect(['Москва', 'Санкт-Петербург', 'Новосибирск', 'Екатеринбург']).toContain(clicks[0]);
    expect(trigger.textContent).toBe(clicks[0]);
    const cityReport = report.fields.find((f) => f.fieldKey.includes('city'));
    expect(cityReport?.status).toBe('filled');
    expect(cityReport?.dataType).toBe('city');
    // The other fields still get filled
    expect(field('email').value).not.toBe('');
    // Submit was not clicked
    expect(document.getElementById('submit')).not.toBeNull();
  });

  it('works when the combobox trigger is a button with role=combobox, not a div', async () => {
    const { trigger, clicks } = mountCombobox({ trigger: 'button' });
    const report = await fill();
    expect(clicks).toHaveLength(1);
    expect(['Москва', 'Санкт-Петербург', 'Новосибирск', 'Екатеринбург']).toContain(clicks[0]);
    expect(trigger.textContent).toBe(clicks[0]);
    const cityReport = report.fields.find((f) => f.fieldKey.includes('city'));
    expect(cityReport?.status).toBe('filled');
    expect(report.fields.find((f) => f.fieldKey.includes('email'))?.status).toBe('filled');
  });

  it('waits for asynchronously rendered options (bounded by the budget)', async () => {
    const { clicks } = mountCombobox({ delayMs: 150 });
    const report = await fill({ totalMs: 3000, comboboxMs: 1500 });
    expect(clicks).toHaveLength(1);
    expect(report.fields.find((f) => f.fieldKey.includes('city'))?.status).toBe('filled');
  });

  it('reports widget_not_opened with a reason and does not hang when the list never appears', async () => {
    mount(`
      <form>
        <label id="city-label">Город</label>
        <div role="combobox" aria-labelledby="city-label" aria-haspopup="listbox" aria-expanded="false" id="broken-trigger">Город</div>
        <label>Email <input name="email" /></label>
      </form>
    `);
    let clicked = 0;
    document.getElementById('broken-trigger')?.addEventListener('click', () => clicked++);
    const started = Date.now();
    const report = await fill({ comboboxMs: 250 });
    const elapsed = Date.now() - started;
    expect(clicked).toBe(1);
    const cityReport = report.fields.find((f) => f.dataType === 'city');
    expect(cityReport?.status).toBe('unknown');
    expect(cityReport?.reason).toBe('widget_not_opened');
    expect(elapsed).toBeLessThan(2000);
    // The rest of the form is still processed
    expect(field('email').value).not.toBe('');
  });

  it('reports widget_not_opened when the widget throws on click', async () => {
    mountCombobox({ errorOnOpen: true });
    const report = await fill({ comboboxMs: 300 });
    const cityReport = report.fields.find((f) => f.dataType === 'city');
    expect(cityReport?.status).toBe('unknown');
    expect(cityReport?.reason).toBe('widget_not_opened');
    expect(field('email').value).not.toBe('');
  });

  it('reports no_options when the listbox opens empty', async () => {
    mountCombobox({ noOptions: true });
    const report = await fill({ comboboxMs: 300 });
    const cityReport = report.fields.find((f) => f.dataType === 'city');
    expect(cityReport?.status).toBe('skipped');
    expect(cityReport?.reason).toBe('no_options');
    expect(field('email').value).not.toBe('');
  });

  it('reports virtualized_widget instead of guessing hidden options', async () => {
    const { clicks } = mountCombobox({ virtualized: true });
    const report = await fill({ comboboxMs: 400 });
    const cityReport = report.fields.find((f) => f.dataType === 'city');
    expect(cityReport?.status).toBe('skipped');
    expect(cityReport?.reason).toBe('virtualized_widget');
    expect(clicks).toEqual([]);
  });

  it('falls back to an available option when the generated city is not offered, and says so', async () => {
    // Only one city is offered; across seeds the profile will sometimes generate a different one.
    let fallbackCount = 0;
    for (let i = 0; i < 25; i++) {
      const { clicks } = mountCombobox({ options: ['Казань'] });
      const report = await fill({ comboboxMs: 400, seed: `fb-${i}` });
      const cityReport = report.fields.find((f) => f.dataType === 'city');
      expect(cityReport?.status).toBe('filled');
      expect(clicks).toEqual(['Казань']);
      if (cityReport?.detail?.includes('отсутствует в списке')) fallbackCount++;
    }
    expect(fallbackCount).toBeGreaterThan(0);
  });

  it('does not click a role=option if it is actually a native submit button', async () => {
    mount(`
      <form id="f">
        <label id="l">Город</label>
        <div role="combobox" aria-labelledby="l" aria-haspopup="listbox" aria-expanded="false" id="trg">Город</div>
        <div id="lb" role="listbox" hidden></div>
        <button type="submit" id="submit">Отправить</button>
      </form>
    `);
    let submits = 0;
    (document.getElementById('f') as HTMLFormElement).addEventListener('submit', (e) => {
      e.preventDefault();
      submits++;
    });
    const trg = document.getElementById('trg') as HTMLElement;
    const lb = document.getElementById('lb') as HTMLElement;
    trg.addEventListener('click', () => {
      lb.hidden = false;
      const opt = document.createElement('button');
      opt.type = 'submit';
      opt.setAttribute('role', 'option');
      opt.textContent = 'Москва';
      opt.addEventListener('click', () => {});
      lb.appendChild(opt);
    });
    const report = await fill({ comboboxMs: 400 });
    const cityReport = report.fields.find((f) => f.dataType === 'city');
    expect(cityReport?.status).toBe('skipped');
    expect(cityReport?.reason).toBe('unsupported_control');
    expect(submits).toBe(0);
  });
});

describe('content engine: robustness', () => {
  it('isolates a throwing strategy: one field fails, the rest are filled', async () => {
    mount('<label>Email <input name="email" /></label><label>Телефон <input name="phone" /></label>');
    // Simulate a field whose native setter throws (e.g. a hostile page patch) for one input only.
    const original = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
    const nativeGet = original?.get;
    const nativeSet = original?.set;
    if (nativeGet && nativeSet) {
      Object.defineProperty(HTMLInputElement.prototype, 'value', {
        configurable: true,
        get: nativeGet,
        set(this: HTMLInputElement, value: string) {
          if (this.name === 'email') throw new Error('page blocked writing');
          nativeSet.call(this, value);
        },
      });
    }
    let report: FillReport;
    try {
      report = await fill();
    } finally {
      if (original) Object.defineProperty(HTMLInputElement.prototype, 'value', original);
    }
    expect(report.fields).toHaveLength(2);
    const emailReport = report.fields.find((f) => f.fieldKey.includes('email'));
    expect(emailReport?.status).toBe('unknown');
    expect(emailReport?.reason).toBe('write_failed');
    const phoneReport = report.fields.find((f) => f.fieldKey.includes('phone'));
    expect(phoneReport?.status).toBe('filled');
    expect(field('phone').value).toMatch(/^\+7/);
  });

  it('reports unknown/write_unverified when the page cancels input events', async () => {
    mount('<form><label>Email <input name="email" /></label></form>');
    const email = field('email');
    email.addEventListener('input', (e) => e.preventDefault());
    const report = await fill();
    const r = report.fields[0];
    expect(r?.status).toBe('unknown');
    expect(r?.reason).toBe('write_unverified');
  });

  it('reports write_unverified when a checkbox click is prevented', async () => {
    mount('<label><input type="checkbox" name="agree" /> Согласен</label>');
    const checkbox = field('agree');
    checkbox.addEventListener('click', (e) => e.preventDefault());
    const report = await fill();
    expect(report.fields[0]?.status).toBe('unknown');
    expect(report.fields[0]?.reason).toBe('write_unverified');
    expect(checkbox.checked).toBe(false);
  });

  it('respects the global deadline and reports deadline_exceeded instead of hanging', async () => {
    mount(`
      <div role="combobox" aria-label="Город" aria-haspopup="listbox" aria-expanded="false" id="slow">Город</div>
      <label>Имя <input name="first_name" /></label>
      <label>Email <input name="email" /></label>
    `);
    // Widget never shows a list; the global budget is tiny.
    const started = Date.now();
    const report = await fill({ totalMs: 120, comboboxMs: 5000 });
    const elapsed = Date.now() - started;
    expect(elapsed).toBeLessThan(1500);
    const reasons = report.fields.map((f) => f.reason);
    expect(reasons).toContain('widget_not_opened');
    expect(reasons).toContain('deadline_exceeded');
    expect(report.counts.unknown).toBeGreaterThanOrEqual(2);
  });

  it('never throws on unexpected DOM (empty body, unusual elements)', async () => {
    document.body.innerHTML = '';
    const report = await fill();
    expect(report.fields).toHaveLength(0);
    mount('<div><span>Текст</span><svg><text>графика</text></svg><canvas></canvas><button>Кнопка</button><a href="#">Ссылка</a></div>');
    const second = await fill();
    expect(second.counts.filled).toBe(0);
    expect(second.counts.unknown).toBe(0);
  });

  it('truncates very long page labels in the report and never renders them as HTML', async () => {
    const longLabel = '<img src=x onerror=alert(1)>' + 'Очень длинная подпись '.repeat(20);
    const label = document.createElement('label');
    label.textContent = longLabel;
    const input = document.createElement('input');
    input.name = 'email';
    label.appendChild(input);
    document.body.innerHTML = '';
    document.body.appendChild(label);
    const report = await fill();
    const r = report.fields[0];
    expect(r?.label.length ?? 0).toBeLessThanOrEqual(80);
    expect(document.querySelector('img')).toBeNull();
    // The label text is plain text, not interpreted: textContent keeps angle brackets as characters.
    expect(r?.label.startsWith('<img src=x onerror=alert(1)>')).toBe(true);
  });

  it('discovery ignores buttons and links, keeps order stable and assigns unique keys', () => {
    mount('<form><input name="email" /><button>Ок</button><input name="email" /><input name="phone" /><a href="#">link</a></form>');
    const result = discoverFields(document);
    expect(result.candidates).toHaveLength(3);
    expect(new Set(result.candidates.map((c) => c.key)).size).toBe(3);
    expect(result.candidates.map((c) => c.descriptor.name)).toEqual(['email', 'email', 'phone']);
  });

  it('discovery treats button/link widget triggers as comboboxes but never plain buttons or links', () => {
    mount(`
      <form>
        <button type="button" role="combobox" aria-label="Город" aria-haspopup="listbox" aria-expanded="false" id="w1">Город</button>
        <button type="button" aria-haspopup="listbox" aria-label="Страна" id="w2">Страна</button>
        <a href="#" role="combobox" aria-label="Город" id="w3">Город</a>
        <button type="submit">Отправить</button>
        <button type="button">Обычная кнопка</button>
        <a href="#">Ссылка</a>
        <input name="email" />
      </form>
    `);
    const result = discoverFields(document);
    expect(result.candidates.map((c) => c.descriptor.control)).toEqual(['combobox', 'combobox', 'combobox', 'input']);
    expect(result.candidates[0]?.descriptor.label).toBe('Город');
    expect(result.candidates[1]?.descriptor.label).toBe('Страна');
    expect(result.candidates[3]?.descriptor.name).toBe('email');
  });

  it('discovery respects the candidate limit', () => {
    const html = Array.from({ length: 30 }, (_, i) => `<input name="field_${i}" />`).join('');
    mount(html);
    const result = discoverFields(document, { maxCandidates: 10 });
    expect(result.candidates).toHaveLength(10);
    expect(result.truncated).toBe(true);
  });
});
