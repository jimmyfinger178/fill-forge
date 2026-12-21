# Store listing copy / Тексты листинга

## Русский (основной)

**Название:** Dummy Deck — тестовые данные в формы

**Краткое описание (до 132 символов):** Заполняет веб-формы тестовыми данными по клику. Только запись, без отправки, CAPTCHA и сети.

**Полное описание:**

```text
Dummy Deck — расширение для Chromium, которое заполняет веб-формы реалистичными вымышленными тестовыми данными по клику. Инструмент для QA-инженеров и frontend-разработчиков: проверять формы, валидацию и вёрстку без ручного ввода.

ТЕСТОВЫЕ ДАННЫЕ. Расширение только записывает сгенерированные значения. Оно не читает то, что пользователь ввёл в поля, не отправляет формы, не нажимает кнопки «Отправить» и ссылки, не трогает CAPTCHA и поля загрузки файлов, не использует сеть и не собирает данные. Всё работает локально на компьютере пользователя.

Возможности:
• Три профиля:
  – «Валидный пользователь RU» — единая персона: ФИО с отчеством, email на зарезервированных доменах, телефон, ИНН, СНИЛС, ОГРН, паспорт, карта Visa/MasterCard по алгоритму Луна, IBAN, SWIFT, водительское удостоверение, NINO и автомобиль с VIN.
  – «Валидный пользователь EN» — en-US персона: адрес, ZIP, штат, телефон +1 (AAA) 555-01xx, SSN, ABA routing, карта и автомобиль США.
  – «Edge-cases» — XSS/SQL-строки, эмодзи, строки до 5000 символов, битые контрольные суммы и несуществующие даты.
• Воспроизводимость: один seed и профиль дают одни и те же значения и согласованную персону; поле «Повторите пароль» получает то же значение, что и пароль.
• Поддержка текстовых полей, textarea, date, time, month, number, range, color, select, ARIA-combobox, чекбоксов и radio-групп. Группа одноимённых radio — один кандидат в отчёте; «Пол» и «Обращение» согласованы с персоной, disabled-варианты не выбираются.
• Семантический выбор пунктов списков: страны, штаты США, месяцы, тип карты, пол, обращение. Подсказки-заглушки никогда не выбираются; для строгих списков лучше пропустить поле, чем подставить случайное значение.
• Пользовательские правила полей: кнопка «Выбрать поле на странице» подсвечивает поля, клик открывает панель с выбором генератора или фиксированного значения. Правило хранится локально для текущего домена, применяется после guards и не обходит CAPTCHA, скрытые, отключённые и readonly поля. В отчёте поле помечается как заполненное правилом, значение в отчёт не попадает.
• Подробный отчёт по каждому полю: «Заполнено» / «Пропущено» / «Неизвестно» и причина на русском.
• «Проверить страницу» (dry-run) — план заполнения без записи на страницу и без сохранения отчёта; «Очистить заполненное» — убирает только значения последнего запуска на этой же странице, не читая поля.
• Горячие клавиши Alt+Shift+F (заполнить) и Alt+Shift+G (новый seed и заполнить), переназначаемые в chrome://extensions/shortcuts.
• Явное подтверждение нового домена, видимый бейдж «ТЕСТОВЫЕ ДАННЫЕ · Dummy Deck», запуск из контекстного меню.
• Pro (лицензионный ключ, 14-дневный пробный период или публичный demo-ключ): несколько именованных наборов правил на домен, импорт и экспорт наборов dummydeck.rules/v1, экспорт отчёта в JSON и CSV (без значений полей). Проверка ключа офлайн, без сети.

Разрешения: activeTab (доступ к активной вкладке только после клика), scripting (внедрение скрипта по клику), storage (локальное хранение настроек, правил, лицензии и отчёта без значений), contextMenus (пункт меню). Нет host_permissions, постоянных content-скриптов, storage.sync и внешних зависимостей в рантайме.
```

## English (secondary)

**Name:** Dummy Deck — Test Data Form Filler

**Short description (up to 132 chars):** Fill web forms with realistic test data in one click. Write-only, offline, no form submits.

**Full description:**

```text
Dummy Deck is a Chromium extension that fills web forms with realistic fictional test data in one click. It is built for QA engineers and frontend developers who test forms, validation and layout without typing.

TEST DATA ONLY. The extension only writes generated values. It never reads what you typed into fields, never submits forms, never clicks "Submit" buttons or links, never touches CAPTCHA or file inputs, makes zero network requests and collects no data. Everything runs locally on your computer.

Features:
• Three profiles:
  – RU valid user: a single coherent persona with full name, email on reserved domains, phone, Russian tax and insurance IDs with valid checksums, passport, Luhn-valid test card, IBAN, SWIFT, driver license, UK NINO and a vehicle with VIN.
  – EN valid user: en-US persona with address, ZIP, state, phone +1 (AAA) 555-01xx, SSN, ABA routing, US card and vehicle.
  – Edge-cases: XSS/SQL strings, emoji, strings up to 5000 chars, broken checksums and invalid dates.
• Reproducibility: one seed and profile give the same values and one coherent persona; "Repeat password" gets the same value as the password field.
• Supports text inputs, textarea, date, time, month, number, range, color, select, ARIA comboboxes, checkboxes and radio groups. A radio group is one candidate in the report; Gender and Salutation follow the persona; disabled options are never chosen.
• Semantic option matching: countries, US states, months, card brands, gender, salutation. Placeholder options are never chosen; strict lists skip the field instead of guessing.
• Custom field rules: "Pick a field on the page" highlights fields, a click opens a panel to pick a generator or a fixed value. Rules are stored locally per domain, apply after guards and never bypass CAPTCHA, hidden, disabled or readonly fields. The report marks the field as rule-filled and never includes the value.
• Detailed per-field report: Filled / Skipped / Unknown with a reason.
• "Preview page" (dry run) shows a fill plan without writing or saving a report; "Clear filled" removes only the values written by the last run on the same page, without reading fields.
• Keyboard shortcuts Alt+Shift+F (fill) and Alt+Shift+G (new seed and fill), remappable at chrome://extensions/shortcuts.
• Explicit confirmation for new domains, a visible "TEST DATA · Dummy Deck" badge, context-menu launch.
• Pro (license key, 14-day trial or public demo key): multiple named rule sets per domain, import/export of dummydeck.rules/v1 rule sets, JSON and CSV report export without field values. Keys are verified offline, no network.

Permissions: activeTab (active tab access only after a click), scripting (inject on click), storage (local settings, rules, license and metadata-only report), contextMenus (menu item). No host_permissions, no persistent content scripts, no sync storage, no runtime dependencies.
```

## Single purpose / Одна цель

**EN:** Dummy Deck has a single purpose: at the user's explicit click, fill fields of the currently open web form with fictional test data to help test forms, validation and layout. Profiles, field rules, the report and licensing exist only to support that purpose.

**RU:** Dummy Deck решает одну задачу: по явному клику пользователя заполняет поля открытой веб-формы вымышленными тестовыми данными для проверки форм, валидации и вёрстки. Профили, правила полей, отчёт и лицензия лишь обслуживают эту цель.

## Permission justifications / Обоснование разрешений

| Permission | EN justification | RU обоснование |
| --- | --- | --- |
| `activeTab` | Access the active tab only after the user clicks the toolbar icon or the context-menu item, so the extension can fill the form the user chose. | Доступ к активной вкладке только после клика по иконке или пункту меню. |
| `scripting` | Inject the content script on demand in response to the same user click. No declared content scripts. | Внедрение content-скрипта по требованию, по тому же клику; постоянных content-скриптов нет. |
| `storage` | Store settings, user field rules, the license key and the last report (metadata only) locally. `storage.sync` is not used. | Локальное хранение настроек, правил, ключа и отчёта без значений полей; `storage.sync` не используется. |
| `contextMenus` | Add the "Fill form with test data (Dummy Deck)" item to the context menu. | Пункт «Заполнить форму тестовыми данными (Dummy Deck)» в контекстном меню. |
| `commands` | Declares two keyboard shortcuts (Alt+Shift+F to fill, Alt+Shift+G to fill with a new seed); remappable at chrome://extensions/shortcuts. Needs no extra permissions. | Две горячие клавиши (Alt+Shift+F — заполнить, Alt+Shift+G — новый seed и заполнить), переназначаются на chrome://extensions/shortcuts; дополнительных разрешений не требуют. |
| Remote code | None. All code is bundled; eval, new Function, remote scripts and URLs are forbidden and checked by the security audit. | Нет. Весь код в пакете; `eval`, `new Function`, внешние скрипты и URL запрещены и проверяются аудитом. |
| Data collection | None. No personal data is collected, sold or transferred; no analytics or telemetry. | Нет. Персональные данные не собираются, не продаются и не передаются; аналитики и телеметрии нет. |

## Privacy practices answers (Chrome Web Store)

- Does the extension collect user data? **No.**
- Does it use data for purposes unrelated to the single purpose? **No.**
- Does it determine creditworthiness or for lending purposes? **No.**
- Does it sell or transfer user data to third parties? **No.**
- Does it use or transfer user data to determine creditworthiness or for lending? **No.**
- Does it use or transfer user data for tracking? **No.**
- Privacy policy URL: `https://github.com/jimmyfinger178/fill-forge/blob/main/PRIVACY.md`

## Assets / Материалы

- Icons: `store-assets/icons/icon16.png`, `icon32.png`, `icon48.png`, `icon128.png`.
- Small promo tile: `store-assets/promo-tile-440x280.png`.
- Screenshots (1280×800): `store-assets/screenshots/01-demo-before.png` … `08-picker.png`.
- Package: `npm run package` → `release/dummy-deck-0.4.0.zip`.
