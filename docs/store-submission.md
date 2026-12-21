# Store listing — Chrome Web Store and Microsoft Edge Add-ons

Тексты и материалы для подачи бесплатной сборки Dummy Deck 0.4.0 (Pro-функции открываются ключом, пробным периодом или demo-ключом). Zip для загрузки в кабинет — `npm run package` → `release/dummy-deck-<версия>.zip` (в корне архива `manifest.json`).

## 1. Основные данные листинга

| Поле | Значение |
| --- | --- |
| Название (RU) | Dummy Deck — тестовые данные в формы |
| Название (EN) | Dummy Deck — Test Data Form Filler |
| Краткое описание (RU, до 132 символов) | Заполняет веб-формы тестовыми данными по клику. Только запись, без отправки, CAPTCHA и сети. |
| Краткое описание (EN, до 132 символов) | Fill web forms with realistic test data in one click. Write-only, offline, no form submits. |
| Категория | Developer Tools (Инструменты разработчика) |
| Язык по умолчанию | Русский (ru); английский — дополнительный |
| Политика конфиденциальности | `https://jimmyfinger178.github.io/fill-forge/privacy.html` (или ссылка на `PRIVACY.md` в репозитории; на Pages можно положить копию) |
| Домашняя страница | `https://jimmyfinger178.github.io/fill-forge/` |
| Поддержка | `https://github.com/jimmyfinger178/fill-forge/issues` |
| Исходный код | `https://github.com/jimmyfinger178/fill-forge` |

Страница политики на лендинге уже есть: `site/privacy.html` (публикуется вместе с сайтом на GitHub Pages). Альтернатива для кабинета — ссылка на `https://github.com/jimmyfinger178/fill-forge/blob/main/PRIVACY.md` (GitHub отдаёт её как HTML-страницу).

## 2. Single purpose (одна цель)

**RU.** Dummy Deck решает одну задачу: по явному клику пользователя заполняет поля открытой веб-формы вымышленными тестовыми данными (например, имя, email, телефон, адрес, номер карты, документы) для проверки форм, валидации и вёрстки. Все остальные возможности — профили, правила полей, отчёт, лицензия — лишь обслуживают эту единственную цель.

**EN.** Dummy Deck has a single purpose: at the user's explicit click, it fills fields of the currently open web form with fictional test data (such as name, email, phone, address, card number, documents) to help test forms, validation and layout. Profiles, field rules, the report and licensing exist only to support that purpose.

## 3. Описание (RU)

```text
Dummy Deck — расширение для Chromium, которое заполняет веб-формы реалистичными вымышленными тестовыми данными по клику. Инструмент для QA-инженеров и frontend-разработчиков: проверять формы, валидацию и вёрстку без ручного ввода.

ТЕСТОВЫЕ ДАННЫЕ. Расширение только записывает сгенерированные значения. Оно не читает то, что пользователь ввёл в поля, не отправляет формы, не нажимает кнопки «Отправить» и ссылки, не трогает CAPTCHA и поля загрузки файлов, не использует сеть и не собирает данные. Всё работает локально.

Возможности:
• Три профиля: «Валидный пользователь RU» (ФИО, ИНН, СНИЛС, ОГРН, паспорт, карта по алгоритму Луна, IBAN, SWIFT, водительское удостоверение, NINO, автомобиль с VIN), «Валидный пользователь EN» (en-US: адрес, ZIP, штат, SSN, ABA routing) и «Edge-cases» (XSS/SQL-строки, эмодзи, длинные строки, битые контрольные суммы, несуществующие даты).
• Единая персона: имя, email, телефон, адрес, карта и документы согласованы между полями; один seed воспроизводит одни и те же значения.
• Поддержка текстовых полей, textarea, date, time, month, number, range, color, select, ARIA-combobox, чекбоксов и radio-групп (группа — один кандидат в отчёте, «Пол» и «Обращение» согласованы с персоной).
• Семантический выбор пунктов списков: страны, штаты, месяцы, тип карты, пол, обращение; заглушки не выбираются.
• Свои правила для полей: кнопка «Выбрать поле на странице» запускает подсветку полей, клик открывает панель с выбором генератора или фиксированного значения. Правило хранится локально для текущего домена и не обходит защиты (CAPTCHA, скрытые, отключённые, readonly, файлы).
• Подробный отчёт по каждому полю с причиной на русском; значения в отчёт не попадают.
• «Проверить страницу» (dry-run): план заполнения без записи на страницу, чтения значений и сохранения отчёта.
• «Очистить заполненное»: убирает только значения, записанные последним запуском на этой же странице; значения полей при этом не читаются.
• Горячие клавиши Alt+Shift+F (заполнить) и Alt+Shift+G (новый seed и заполнить), переназначаемые в chrome://extensions/shortcuts.
• Явное подтверждение нового домена, видимый бейдж «ТЕСТОВЫЕ ДАННЫЕ», запуск из контекстного меню.
• Pro (по ключу, 14-дневный пробный период или demo-ключ): несколько именованных наборов правил на домен, импорт и экспорт наборов JSON, экспорт отчёта в JSON и CSV.

Разрешения: activeTab (доступ к активной вкладке только после клика), scripting (внедрение скрипта по клику), storage (локальные настройки, правила, лицензия и отчёт без значений), contextMenus (пункт меню). Нет host_permissions, постоянных content-скриптов и синхронизации между устройствами. Лицензия проверяется офлайн через WebCrypto. Горячие клавиши не требуют дополнительных разрешений.
```

## 4. Description (EN)

```text
Dummy Deck is a Chromium extension that fills web forms with realistic fictional test data in one click. Built for QA engineers and frontend developers to test forms, validation and layout without typing.

TEST DATA ONLY. The extension only writes generated values. It never reads what you typed into fields, never submits forms, never clicks "Submit" buttons or links, never touches CAPTCHA or file inputs, makes zero network requests and collects no data. Everything runs locally.

Features:
• Three profiles: RU valid user (full name, Russian tax/insurance IDs with valid checksums, passport, Luhn-valid test card, IBAN, SWIFT, driver license, UK NINO, vehicle with VIN), EN valid user (en-US address, ZIP, state, SSN, ABA routing) and Edge-cases (XSS/SQL strings, emoji, long strings, broken checksums, invalid dates).
• One coherent persona: name, email, phone, address, card and documents match each other; the same seed reproduces the same values.
• Text inputs, textarea, date, time, month, number, range, color, select, ARIA comboboxes, checkboxes and radio groups (a group is one candidate in the report; Gender and Salutation follow the persona).
• Semantic option matching: countries, US states, months, card brands, gender, salutation; placeholder options are never chosen.
• Custom field rules: "Pick a field on the page" highlights fields, a click opens a panel to choose a generator or a fixed value. Rules are stored locally per domain and never bypass guards (CAPTCHA, hidden, disabled, readonly, file inputs).
• Detailed per-field report with a reason for every skip; field values never appear in reports.
• "Preview page" (dry run): a fill plan without writing to the page, reading existing values or saving the report.
• "Clear filled": removes only the values written by the last run on the same page; existing field values are never read.
• Keyboard shortcuts Alt+Shift+F (fill) and Alt+Shift+G (new seed and fill), remappable at chrome://extensions/shortcuts.
• Explicit domain confirmation, visible "TEST DATA" badge, context-menu launch.
• Pro (license key, 14-day trial or demo key): multiple named rule sets per domain, JSON import/export of rule sets, JSON/CSV report export.

Permissions: activeTab (active tab access only after a click), scripting (inject on click), storage (local settings, rules, license and report without values), contextMenus (menu item). No host_permissions, no persistent content scripts, no sync storage. License keys are verified offline with WebCrypto. Keyboard shortcuts need no extra permissions.
```

## 5. Обоснование разрешений (для формы Privacy practices / Permission justification)

| Разрешение / ключ | Обоснование (RU) | Justification (EN) |
| --- | --- | --- |
| `activeTab` | Доступ к активной вкладке только после клика по иконке или пункту меню — чтобы заполнить форму на открытой пользователем странице. | Accesses the active tab only after the user clicks the toolbar icon or the context-menu item, so the extension can fill the form on the page the user chose. |
| `scripting` | Внедрение content-скрипта по требованию (по тому же клику). Постоянных content-скриптов нет. | Injects the content script on demand in response to the same user click. There are no declared content scripts. |
| `storage` | Локальное хранение настроек (профиль, seed, подтверждённые домены), пользовательских правил, лицензионного ключа и последнего отчёта без значений полей. `storage.sync` не используется. | Stores settings (profile, seed, confirmed domains), user field rules, the license key and the last report (metadata only) locally. Sync storage is not used. |
| `contextMenus` | Добавляет пункт «Заполнить форму тестовыми данными (Dummy Deck)» в контекстное меню. | Adds the "Fill form with test data (Dummy Deck)" item to the browser context menu. |
| Нет `host_permissions` | Расширению не нужен постоянный доступ к сайтам: оно работает только на активной вкладке после клика. | No persistent access to sites is needed: it works only on the active tab after a click. |
| Нет удалённого кода | Весь код входит в пакет расширения; `eval`, `new Function`, внешние скрипты и URL запрещены и проверяются аудитом. | All code is bundled; eval, new Function, remote scripts and URLs are forbidden and checked by the audit script. |

Дополнительно для формы «Privacy practices» в CWS:

- **Собирает ли расширение персональные данные?** Нет. Данные не передаются разработчику и третьим лицам (кодируется как «не собирает и не передаёт»).
- **Использует ли расширение данные для целей, не связанных с единственной целью?** Нет.
- **Использует ли для определения кредитоспособности или выдачи кредитов?** Нет.
- **Продаёт ли данные?** Нет.
- **Использует ли/передаёт ли данные для отслеживания?** Нет.
- **Ссылка на политику конфиденциальности:** `PRIVACY.md` (или `docs/privacy.md`).

## 6. Графика для листинга

Все изображения лежат в `store-assets/`:

| Файл | Размер | Назначение |
| --- | --- | --- |
| `store-assets/icons/icon16.png`, `icon32.png`, `icon48.png`, `icon128.png` | 16×16, 32×32, 48×48, 128×128 | Иконки store-листинга (копии `public/icons/`) |
| `store-assets/promo-tile-440x280.png` | 440×280 | Небольшая промо-плитка (CWS small promo tile) |
| `store-assets/screenshots/01-demo-before.png` | 1280×800 | Демо-страница до заполнения |
| `store-assets/screenshots/02-ru-filled.png` | 1280×800 | Демо-страница после заполнения профилем RU |
| `store-assets/screenshots/03-ru-payment-vehicle.png` | 1280×800 | Карта, документы и автомобиль (RU) |
| `store-assets/screenshots/04-en-profile.png` | 1280×800 | Английский профиль (EN) |
| `store-assets/screenshots/05-on-page-confirm.png` | 1280×800 | Панель подтверждения на странице (контекстное меню) |
| `store-assets/screenshots/06-popup-report.png` | 1280×800 | Popup с отчётом о заполнении (на фоне демо-страницы) |
| `store-assets/screenshots/07-popup-pro.png` | 1280×800 | Popup с активированным Pro: наборы правил и лицензия |
| `store-assets/screenshots/08-picker.png` | 1280×800 | Picker: подсветка поля и панель «Правило для поля» |

Скриншоты 1280×800 генерируются e2e-прогоном (`npm run test:e2e`, сценарии `tests/e2e/pro.spec.ts`) из Chromium: страницы (`01`–`05`, `08`) снимаются в окне 1280×800, а кадры popup (`06`, `07`) — это страница popup, отрисованная в канве 1280×800 центрированной колонкой 392px на светлом фоне. Значения полей и значения правил в кадры не попадают.

## 7. Чеклист подачи

### Chrome Web Store (регистрация разработчика — $5 единоразово)

- [ ] Оплатить регистрацию разработчика CWS и принять соглашение.
- [ ] Заполнить карточку: название, краткое и полное описание (раздел 3/4), категория Developer Tools, язык ru.
- [ ] Загрузить `release/dummy-deck-0.4.0.zip` (собран `npm run package`).
- [ ] Указать single purpose (раздел 2).
- [ ] Заполнить Privacy practices: разрешения и обоснования (раздел 5), ссылку на политику конфиденциальности, отметить «не собирает данные».
- [ ] Загрузить иконки 16/32/48/128, promo-плитку 440×280 и 1–5 скриншотов 1280×800 из `store-assets/`.
- [ ] Проверить, что в zip нет `host_permissions`, `content_scripts`, внешних URL (это гарантирует `npm run check:security`, а e2e-манифест в `dist-e2e` в релиз не попадает).
- [ ] Указать контактный email поддержки и ссылку на GitHub Issues.
- [ ] Отправить на проверку (обычно 1–3 рабочих дня; возможны вопросы ревьюера — отвечать со ссылкой на `docs/security.md` и скриншотами отчёта).
- [ ] После публикации: обновить ссылки в README, `site/index.html` и в `docs/store-submission.md`; добавить бейдж магазина.

### Microsoft Edge Add-ons (бесплатно)

- [ ] Войти в Partner Center (Microsoft Edge program) — регистрация бесплатна.
- [ ] Создать новое расширение, загрузить тот же `release/dummy-deck-0.4.0.zip` (Edge принимает Chromium MV3-пакет без изменений).
- [ ] Заполнить листинг (RU/EN описания из разделов 3/4), категорию Developer Tools, язык ru.
- [ ] Загрузить иконки, скриншоты и promo-плитку из `store-assets/`.
- [ ] Заполнить «Notes for certification»: как проверить — открыть демо-страницу `npm run demo` или любую локальную форму, нажать иконку, подтвердить домен, «Заполнить форму»; Pro-функции — кнопка «Попробовать Pro — 14 дней» или demo-ключ из README; сеть не используется.
- [ ] Указать политику конфиденциальности, контакт поддержки и ссылку на репозиторий.
- [ ] Отправить на проверку (обычно до 7 рабочих дней).
- [ ] После публикации: обновить ссылки в README и на лендинге.

### Общее после публикации

- [ ] Проверить установку из магазина на чистом профиле Chromium (Chrome и Edge).
- [ ] Пройти acceptance-чеклист из комментария к релизу `v0.4.0`.
- [ ] Проверить, что demo-ключ активирует Pro в магазинной сборке (публичный ключ совпадает с `src/pro/publicKey.ts`).

## 8. Что не делать при подаче

- Не заявлять в листинге функций, которых нет (английский интерфейс, Firefox/Safari, синхронизация, серверные проверки лицензии, чтение значений полей или отмена с восстановлением). Горячие клавиши `Alt+Shift+F` и `Alt+Shift+G` с 0.4.0 есть и заявляться могут.
- Не публиковать в описании приватный ключ или персональные данные покупателей.
- Не добавлять в поставляемый манифест `host_permissions` ради e2e — e2e использует отдельную сборку `dist-e2e/`.
- Не использовать в описании чужие товарные знаки иначе как в нейтральном сравнении (Fake Filler, Fake Data — только в `docs/pricing.md`, не в листинге магазина).
