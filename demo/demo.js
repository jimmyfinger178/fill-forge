// Demo page behaviour: completely offline, no network requests, no external resources.
// It only demonstrates a custom ARIA combobox, a mock CAPTCHA counter, a closed shadow root
// and counters proving that Dummy Deck never submits forms or clicks CAPTCHA.

const CITIES = ['Москва', 'Санкт-Петербург', 'Новосибирск', 'Екатеринбург', 'Казань', 'Нижний Новгород', 'Челябинск', 'Самара', 'Омск', 'Ростов-на-Дону'];

// ---- Custom ARIA combobox ----
const trigger = document.getElementById('city-combobox');
const triggerText = document.getElementById('city-combobox-text');
const listbox = document.getElementById('city-listbox');

if (trigger && triggerText && listbox) {
  let opened = false;

  const close = () => {
    opened = false;
    trigger.setAttribute('aria-expanded', 'false');
    listbox.hidden = true;
  };

  const open = () => {
    opened = true;
    trigger.setAttribute('aria-expanded', 'true');
    listbox.hidden = false;
  };

  const choose = (li, city) => {
    for (const item of listbox.querySelectorAll('li')) item.setAttribute('aria-selected', 'false');
    li.setAttribute('aria-selected', 'true');
    triggerText.textContent = city;
    close();
  };

  const build = () => {
    if (listbox.children.length > 0) return;
    for (const city of CITIES) {
      const li = document.createElement('li');
      li.setAttribute('role', 'option');
      li.setAttribute('aria-selected', 'false');
      li.textContent = city;
      li.addEventListener('click', (event) => {
        event.stopPropagation();
        choose(li, city);
      });
      listbox.appendChild(li);
    }
  };

  trigger.addEventListener('click', () => {
    if (opened) {
      close();
      return;
    }
    open();
    // Render options asynchronously to exercise the bounded wait in the fill strategy.
    setTimeout(build, 80);
  });

  trigger.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') close();
  });

  document.addEventListener('click', (event) => {
    if (opened && event.target instanceof Node && !listbox.contains(event.target) && !trigger.contains(event.target)) close();
  });
}

// ---- Closed shadow root widget (out of scope for filling) ----
const closedHost = document.getElementById('closed-widget');
if (closedHost) {
  const root = closedHost.attachShadow({ mode: 'closed' });
  const style = document.createElement('style');
  style.textContent =
    "label{display:flex;flex-direction:column;gap:4px;font:600 12px/1.4 system-ui,-apple-system,'Segoe UI',Roboto,Arial,sans-serif;color:#5b6577}" +
    "input{box-sizing:border-box;width:100%;padding:7px 9px;border:1px solid #d9dfea;border-radius:8px;background:#eef0f6;color:#5b6577;font:400 13px/1.4 system-ui,-apple-system,'Segoe UI',Roboto,Arial,sans-serif}";
  const label = document.createElement('label');
  label.textContent = 'Email в закрытом Shadow DOM';
  const input = document.createElement('input');
  input.name = 'closed_shadow_email';
  input.type = 'email';
  input.placeholder = 'closed@example.test';
  label.appendChild(input);
  root.append(style, label);
}

// ---- Mock CAPTCHA: counts any interaction and nests an input that must never be filled ----
const captcha = document.getElementById('mock-captcha');
const captchaCounter = document.getElementById('captcha-clicks');
if (captcha && captchaCounter) {
  let clicks = 0;
  captcha.addEventListener('click', () => {
    clicks += 1;
    captchaCounter.dataset.count = String(clicks);
    captchaCounter.textContent = `Кликов по CAPTCHA: ${clicks}`;
  });
  // A decoy field inside the CAPTCHA container, also reachable via DOM.
  const decoy = document.createElement('input');
  decoy.type = 'text';
  decoy.name = 'captcha_answer';
  decoy.hidden = true;
  captcha.appendChild(decoy);
}

// ---- Submit/reset counters: Dummy Deck must never trigger them ----
const submitButton = document.getElementById('submit-button');

let submitAttempts = 0;
/** @type {Array<{ formId: string, counterId: string, label: string }>} */
const countedForms = [
  { formId: 'registration-form', counterId: 'submit-counter', label: 'Нажатий «Отправить»' },
  { formId: 'payment-form', counterId: 'payment-submit-counter', label: 'Нажатий «Отправить»' },
  { formId: 'en-form', counterId: 'en-submit-counter', label: 'Submit clicks' },
];
for (const { formId, counterId, label } of countedForms) {
  const countedForm = document.getElementById(formId);
  const countedCounter = document.getElementById(counterId);
  if (!countedForm || !countedCounter) continue;
  countedForm.addEventListener('submit', (event) => {
    event.preventDefault();
    submitAttempts += 1;
    countedCounter.dataset.count = String(submitAttempts);
    countedCounter.textContent = `${label}: ${submitAttempts}`;
    if (formId === 'registration-form') document.body.dataset.submitted = 'true';
  });
  countedForm.addEventListener('reset', () => {
    submitAttempts += 1;
    countedCounter.dataset.count = String(submitAttempts);
    countedCounter.textContent = `${label}: ${submitAttempts} (сброс)`;
  });
}
if (submitButton) {
  submitButton.addEventListener('click', () => {
    document.body.dataset.submitClicked = 'true';
  });
}

// Expose read-only diagnostics for automated checks (e2e). No data leaves the page.
window.__dummyDeckDemo = {
  get submitAttempts() {
    return submitAttempts;
  },
  get captchaClicks() {
    return Number(captchaCounter?.dataset.count ?? '0');
  },
  get captchaCheckbox() {
    return document.getElementById('captcha-checkbox');
  },
};
