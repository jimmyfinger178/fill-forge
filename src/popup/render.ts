// Popup UI: rendered with DOM APIs and textContent only (no HTML sinks).
// All visible strings are in Russian; identifiers are English.
import type { FillReport, FieldReport } from '../shared/result';
import type { FieldRule } from '../core/rules/model';
import { countStatuses } from '../shared/result';
import { REASON_TEXT, STATUS_TEXT, USER_ERROR_TEXT } from '../shared/reasons.ru';
import type { PopupState } from './state';

type Child = Node | string | null | undefined | false;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: { className?: string; text?: string; attrs?: Record<string, string>; testId?: string } = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (props.className) node.className = props.className;
  if (props.text !== undefined) node.textContent = props.text;
  if (props.testId) node.setAttribute('data-testid', props.testId);
  if (props.attrs) for (const [key, value] of Object.entries(props.attrs)) node.setAttribute(key, value);
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    node.append(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return node;
}

export interface PopupActions {
  onSelectProfile(id: string): void;
  onSeedInput(value: string): void;
  onRandomSeed(): void;
  onFill(): void;
  onConfirmAndFill(): void;
  onCancelConfirm(): void;
  onRevokeDomain(hostname: string): void;
  onToggleDomains(): void;
  onDismissError(): void;
  onCopySeed(): void;
  /** Starts the on-page field picker (popup closes when the user goes back to the page). */
  onPickField(): void;
  onToggleRules(): void;
  onToggleRule(fieldKey: string): void;
  onDeleteRule(fieldKey: string): void;
  /** License section: key input, activation, one-time trial, removal from this device. */
  onLicenseKeyInput(value: string): void;
  onActivateLicense(): void;
  onStartTrial(): void;
  onRemoveLicense(): void;
}

function formatTime(timestamp: number): string {
  try {
    return new Date(timestamp).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function plural(n: number, one: string, few: string, many: string): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

function summaryLine(counts: { filled: number; skipped: number; unknown: number }): string {
  const parts: string[] = [`Заполнено: ${counts.filled}`];
  if (counts.skipped > 0) parts.push(`пропущено: ${counts.skipped}`);
  if (counts.unknown > 0) parts.push(`неизвестно: ${counts.unknown}`);
  return parts.join(' · ');
}

const STATUS_CLASS: Record<FieldReport['status'], string> = {
  filled: 'status-filled',
  skipped: 'status-skipped',
  unknown: 'status-unknown',
};

function renderReport(report: FillReport, session: FillReport | null): HTMLElement {
  const section = el('section', { className: 'section report', testId: 'report' });
  const header = el('div', { className: 'report-header' },
    el('h2', { text: 'Отчёт о заполнении' }),
    el('span', { className: 'badge-test', text: 'ТЕСТОВЫЕ ДАННЫЕ' }),
  );
  section.append(header);

  section.append(el('p', { className: 'muted', text: `${report.profileTitle} · профиль «${report.profileId}»` }));
  section.append(el('p', { className: 'summary', testId: 'report-summary', text: summaryLine(report.counts) }));
  section.append(el('p', { className: 'muted small', text: `Seed: ${report.seed} · ${report.durationMs} мс · домен ${report.hostname}` }));
  if (!report.indicatorShown) {
    section.append(el('p', { className: 'notice warn', text: 'Не удалось показать индикатор на странице — отчёт всё равно сформирован.' }));
  }

  if (report.fields.length === 0) {
    section.append(el('p', { className: 'muted', text: 'На странице не найдено полей, которые можно заполнить.' }));
  } else {
    const list = el('ul', { className: 'field-list' });
    for (const field of report.fields) {
      const item = el('li', { className: `field ${STATUS_CLASS[field.status]}`, testId: 'report-field' });
      const top = el('div', { className: 'field-top' },
        el('span', { className: 'field-label', text: field.label }),
        el('span', { className: 'field-status', text: STATUS_TEXT[field.status] }),
      );
      const metaParts: string[] = [];
      if (field.dataType) metaParts.push(`тип: ${field.dataType}`);
      if (field.source === 'rule') metaParts.push('источник: правило');
      if (field.frame === 'iframe') metaParts.push('iframe');
      const reasonText = REASON_TEXT[field.reason] ?? field.reason;
      const reason = field.detail ? `${reasonText} — ${field.detail}` : reasonText;
      item.append(top);
      if (metaParts.length > 0) item.append(el('div', { className: 'field-meta', text: metaParts.join(' · ') }));
      item.append(el('div', { className: 'field-reason', text: reason }));
      list.append(item);
    }
    section.append(list);
  }

  if (session && session.startedAt !== report.startedAt) {
    section.append(el('p', { className: 'muted small', text: `Предыдущее заполнение: ${formatTime(session.startedAt)} — ${summaryLine(session.counts)}` }));
  }
  return section;
}

export function renderPopup(root: HTMLElement, state: PopupState, actions: PopupActions): void {
  root.replaceChildren();

  // ---- Header ----
  const header = el('header', { className: 'header' },
    el('div', { className: 'brand' },
      el('span', { className: 'logo', text: 'F', attrs: { 'aria-hidden': 'true' } }),
      el('div', {},
        el('h1', { text: 'FillForge' }),
        el('p', { className: 'tagline', text: 'Тестовые данные для форм — локально и без сети' }),
      ),
    ),
    el('span', { className: 'badge-test', text: 'ТЕСТОВЫЕ ДАННЫЕ' }),
  );
  root.append(header);

  // ---- Fatal error ----
  if (state.error) {
    const box = el('div', { className: 'notice error', attrs: { role: 'alert' }, testId: 'error' },
      el('span', { text: state.error.message }),
      el('button', { className: 'link-btn', text: 'Скрыть', attrs: { type: 'button' } }),
    );
    (box.lastElementChild as HTMLButtonElement).addEventListener('click', actions.onDismissError);
    root.append(box);
  }

  // ---- License / trial (never blocks the free core) ----
  root.append(renderLicense(state, actions));

  // ---- Site card ----
  const site = el('section', { className: 'section site', testId: 'site' });
  if (state.restricted) {
    const code = state.hostname === null ? 'restricted_page' : 'restricted_page';
    site.append(el('p', { className: 'muted', text: USER_ERROR_TEXT[code] }));
  } else if (state.hostname !== null && state.confirmed) {
    site.append(el('div', { className: 'site-row' },
      el('span', { className: 'muted', text: 'Сайт' }),
      el('strong', { text: state.hostname, testId: 'hostname' }),
      el('span', { className: 'chip ok', text: 'подтверждён' }),
    ));
  } else if (state.hostname !== null) {
    const code = el('code', { className: 'host', text: state.hostname, testId: 'hostname' });
    const card = el('div', { className: 'confirm-card', testId: 'confirm-card' },
      el('div', { className: 'confirm-title', text: 'Новый домен' }),
      el('p', { text: 'FillForge ещё не работал на этом сайте. Подтвердите домен, чтобы заполнять здесь формы тестовыми данными.' }),
      el('p', { className: 'muted small' }, 'Домен: ', code),
      el('p', { className: 'muted small', text: 'Согласие запоминается только для этого домена. Отозвать его можно в разделе «Подтверждённые сайты».' }),
      el('div', { className: 'row' },
        el('button', { className: 'btn primary', text: 'Подтвердить и заполнить', attrs: { type: 'button' }, testId: 'confirm-fill' }),
        el('button', { className: 'btn ghost', text: 'Отмена', attrs: { type: 'button' }, testId: 'cancel-confirm' }),
      ),
    );
    const [confirmBtn, cancelBtn] = Array.from(card.querySelectorAll('button'));
    confirmBtn?.addEventListener('click', actions.onConfirmAndFill);
    cancelBtn?.addEventListener('click', actions.onCancelConfirm);
    site.append(card);
  }
  root.append(site);

  // ---- Fill form (only for a confirmed domain) ----
  if (!state.restricted && state.hostname !== null && state.confirmed) {
    const form = el('section', { className: 'section', testId: 'form' });
    form.append(el('label', { className: 'label', text: 'Профиль данных', attrs: { for: 'profile-select' } }));
    const select = el('select', { className: 'input', attrs: { id: 'profile-select' }, testId: 'profile-select' });
    for (const profile of state.profiles) {
      const option = el('option', { text: profile.title, attrs: { value: profile.id } });
      if (profile.id === state.selectedProfileId) option.selected = true;
      select.append(option);
    }
    select.addEventListener('change', () => actions.onSelectProfile(select.value));
    form.append(select);

    const selected = state.profiles.find((p) => p.id === state.selectedProfileId);
    if (selected) form.append(el('p', { className: 'muted small', text: selected.description }));

    form.append(el('label', { className: 'label', text: 'Seed (одинаковый seed даёт одинаковые данные)', attrs: { for: 'seed-input' } }));
    const seedRow = el('div', { className: 'row seed-row' });
    const seedInput = el('input', {
      className: 'input mono', attrs: { id: 'seed-input', type: 'text', maxlength: '64', spellcheck: 'false', autocomplete: 'off' }, testId: 'seed-input',
    });
    seedInput.value = state.seed;
    seedInput.addEventListener('input', () => actions.onSeedInput(seedInput.value));
    const randomBtn = el('button', { className: 'btn ghost', text: 'Случайный', attrs: { type: 'button', title: 'Сгенерировать новый seed' }, testId: 'random-seed' });
    randomBtn.addEventListener('click', actions.onRandomSeed);
    seedRow.append(seedInput, randomBtn);
    form.append(seedRow);

    const actionsRow = el('div', { className: 'row actions-row' });
    const fillBtn = el('button', { className: 'btn primary grow', text: state.busy ? 'Заполняем…' : 'Заполнить форму', attrs: { type: 'button' }, testId: 'fill' });
    if (state.busy) fillBtn.setAttribute('disabled', 'disabled');
    fillBtn.addEventListener('click', actions.onFill);
    const copyBtn = el('button', { className: 'btn ghost', text: 'Копировать seed', attrs: { type: 'button' }, testId: 'copy-seed' });
    copyBtn.addEventListener('click', actions.onCopySeed);
    actionsRow.append(fillBtn, copyBtn);
    form.append(actionsRow);

    const pickRow = el('div', { className: 'row' },
      el('button', { className: 'btn ghost grow', text: 'Выбрать поле на странице', attrs: { type: 'button', title: 'Создать правило для поля: кликните по полю на странице' }, testId: 'pick-field' }),
    );
    (pickRow.firstElementChild as HTMLButtonElement).addEventListener('click', actions.onPickField);
    form.append(pickRow);
    form.append(el('p', { className: 'muted small', text: 'Правило поля применяется после проверок безопасности (guards) и до распознавания типа. Значения правил не показываются в отчёте.' }));

    if (state.notice) form.append(el('p', { className: 'notice ok', text: state.notice, testId: 'notice' }));
    form.append(el('p', { className: 'muted small', text: 'Заполнение не отправляет форму. CAPTCHA и загрузка файлов пропускаются с указанием причины.' }));
    root.append(form);
  }

  // ---- Site rules (for any regular page, even before the domain is confirmed) ----
  if (!state.restricted && state.hostname !== null) {
    root.append(renderRules(state, actions));
  }

  // ---- Last report ----
  if (state.report) {
    root.append(renderReport(state.report, state.sessionReport));
  }

  // ---- Confirmed domains ----
  const domainsSection = el('section', { className: 'section domains', testId: 'domains' });
  const toggle = el('button', { className: 'link-btn', text: state.showDomains ? `Скрыть подтверждённые сайты (${state.domains.length})` : `Подтверждённые сайты (${state.domains.length})`, attrs: { type: 'button' }, testId: 'toggle-domains' });
  toggle.addEventListener('click', actions.onToggleDomains);
  domainsSection.append(toggle);
  if (state.showDomains) {
    if (state.domains.length === 0) {
      domainsSection.append(el('p', { className: 'muted small', text: 'Пока нет подтверждённых сайтов.' }));
    } else {
      const list = el('ul', { className: 'domain-list' });
      for (const item of state.domains) {
        const li = el('li', { className: 'domain-item' },
          el('span', { className: 'domain-name', text: item.hostname }),
          el('span', { className: 'muted small', text: formatTime(item.confirmedAt) }),
          el('button', { className: 'btn ghost small', text: 'Отозвать', attrs: { type: 'button', 'aria-label': `Отозвать подтверждение для ${item.hostname}` }, testId: 'revoke' }),
        );
        li.querySelector('button')?.addEventListener('click', () => actions.onRevokeDomain(item.hostname));
        list.append(li);
      }
      domainsSection.append(list);
    }
  }
  root.append(domainsSection);

  // ---- Footer ----
  const fieldsCount = state.report?.fields.length ?? 0;
  root.append(el('footer', { className: 'footer' },
    el('span', { className: 'muted small', text: statusFootnote(state.report, fieldsCount) }),
  ));
}

function renderLicense(state: PopupState, actions: PopupActions): HTMLElement {
  const section = el('section', { className: 'section license', testId: 'license' });
  const view = state.license;
  const header = el('div', { className: 'license-header' },
    el('h2', { text: 'Лицензия' }),
    el('span', {
      className: `chip ${view?.pro ? 'ok' : 'free'}`,
      text: view?.pro ? (view.tone === 'ok' && view.title.startsWith('DEMO') ? 'DEMO-лицензия' : 'Pro активен') : 'Бесплатно',
      testId: 'license-chip',
    }),
  );
  section.append(header);

  if (view) {
    section.append(el('div', { className: `license-status tone-${view.tone}`, testId: 'license-status' },
      el('div', { className: 'license-title', text: view.title }),
      el('div', { className: 'muted small', text: view.detail }),
      ...(view.trialLine ? [el('div', { className: 'muted small', text: view.trialLine })] : []),
    ));
  }

  const keyInput = el('input', {
    className: 'input mono',
    attrs: { id: 'license-key', type: 'text', spellcheck: 'false', autocomplete: 'off', placeholder: 'FF1-…', 'aria-label': 'Лицензионный ключ' },
    testId: 'license-key',
  });
  keyInput.value = state.licenseKeyDraft;
  keyInput.addEventListener('input', () => actions.onLicenseKeyInput(keyInput.value));
  // The key is never rendered as text; only the masked input holds it while the popup is open.
  section.append(el('label', { className: 'label', text: 'Лицензионный ключ', attrs: { for: 'license-key' } }));
  section.append(keyInput);

  const activateBtn = el('button', { className: 'btn primary', text: state.licenseBusy ? 'Проверяем…' : 'Активировать', attrs: { type: 'button' }, testId: 'license-activate' });
  if (state.licenseBusy) activateBtn.setAttribute('disabled', 'disabled');
  activateBtn.addEventListener('click', actions.onActivateLicense);
  const buttons = el('div', { className: 'row' }, activateBtn);
  if (view?.hasStoredKey) {
    const removeBtn = el('button', { className: 'btn ghost', text: 'Удалить ключ', attrs: { type: 'button' }, testId: 'license-remove' });
    if (state.licenseBusy) removeBtn.setAttribute('disabled', 'disabled');
    removeBtn.addEventListener('click', actions.onRemoveLicense);
    buttons.append(removeBtn);
  }
  section.append(buttons);

  if (view?.canStartTrial) {
    const trialBtn = el('button', { className: 'btn ghost', text: 'Попробовать Pro — 14 дней', attrs: { type: 'button' }, testId: 'trial-start' });
    if (state.licenseBusy) trialBtn.setAttribute('disabled', 'disabled');
    trialBtn.addEventListener('click', actions.onStartTrial);
    section.append(trialBtn);
  }

  if (state.licenseMessage) {
    section.append(el('p', {
      className: `notice ${state.licenseMessage.tone === 'ok' ? 'ok' : 'error'}`,
      text: state.licenseMessage.text,
      testId: 'license-message',
    }));
  }
  section.append(el('p', {
    className: 'muted small',
    text: 'Проверка ключа выполняется офлайн по подписи ECDSA P-256. Ключ и дата старта триала хранятся только в локальном хранилище расширения; сеть не используется. Бесплатные функции работают всегда.',
  }));
  return section;
}

function ruleModeText(rule: FieldRule): string {
  if (rule.mode === 'generator') return `генератор: ${rule.generatorId ?? '—'}`;
  // The fixed value itself is never displayed in the popup, only its presence and length.
  const length = rule.value?.length ?? 0;
  return `фиксированное значение (${length} ${plural(length, 'символ', 'символа', 'символов')})`;
}

function renderRules(state: PopupState, actions: PopupActions): HTMLElement {
  const section = el('section', { className: 'section rules', testId: 'rules' });
  const toggle = el('button', {
    className: 'link-btn',
    text: state.showRules ? `Скрыть правила сайта (${state.rules.length})` : `Правила сайта (${state.rules.length})`,
    attrs: { type: 'button', 'aria-expanded': state.showRules ? 'true' : 'false' },
    testId: 'toggle-rules',
  });
  toggle.addEventListener('click', actions.onToggleRules);
  section.append(toggle);

  if (state.showRules) {
    section.append(el('p', { className: 'muted small', text: `Домен ${state.hostname ?? ''}: правила применяются только здесь. Число правил не ограничено.` }));
    if (state.rules.length === 0) {
      section.append(el('p', { className: 'muted small', text: 'Правил пока нет. Нажмите «Выбрать поле на странице» и укажите поле.' }));
    } else {
      const list = el('ul', { className: 'rule-list' });
      for (const rule of state.rules) {
        const checkbox = el('input', { attrs: { type: 'checkbox', 'aria-label': `Правило для поля ${rule.label || rule.fieldKey}` }, testId: 'rule-toggle' }) as HTMLInputElement;
        checkbox.checked = rule.enabled;
        checkbox.addEventListener('change', () => actions.onToggleRule(rule.fieldKey));
        const deleteBtn = el('button', {
          className: 'btn ghost small',
          text: 'Удалить',
          attrs: { type: 'button', 'aria-label': `Удалить правило для поля ${rule.label || rule.fieldKey}` },
          testId: 'rule-delete',
        });
        deleteBtn.addEventListener('click', () => actions.onDeleteRule(rule.fieldKey));
        const item = el('li', { className: 'rule-item', testId: 'rule-item' },
          el('label', { className: 'rule-check' }, checkbox),
          el('div', { className: 'rule-info' },
            el('span', { className: 'rule-label', text: rule.label || rule.fieldKey }),
            el('span', { className: 'muted small', text: `${ruleModeText(rule)}${rule.enabled ? '' : ' · выключено'}` }),
            el('span', { className: 'muted small mono', text: rule.fieldKey }),
          ),
          deleteBtn,
        );
        list.append(item);
      }
      section.append(list);
    }
  }
  return section;
}

function statusFootnote(report: FillReport | null, fieldsCount: number): string {
  if (!report) return 'Данные остаются на этом компьютере. Сеть не используется.';
  const counted = countStatuses(report.fields);
  const total = counted.filled + counted.skipped + counted.unknown;
  if (total !== fieldsCount) return 'Данные остаются на этом компьютере. Сеть не используется.';
  return `${plural(fieldsCount, 'Поле', 'Поля', 'Полей')}: ${fieldsCount}. Данные остаются на этом компьютере.`;
}

export { el, summaryLine };
