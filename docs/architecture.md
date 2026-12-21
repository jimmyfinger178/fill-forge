# Архитектура Dummy Deck

## Цели

1. **Безопасность по умолчанию:** код, работающий со страницей, физически не умеет читать пользовательские значения, отправлять формы, кликать опасные элементы и ходить в сеть.
2. **Полнота отчёта:** каждое поле формы получает типизированный результат (`filled | skipped | unknown`) с причиной; молчаливых пропусков нет.
3. **Расширяемость:** новый тип данных — это правило классификатора + генератор; новый вид контрола — стратегия; новый профиль — запись в каталоге. Движок при этом не меняется.
4. **Изолированное ядро:** `src/core` не знает про DOM и `chrome.*` и тестируется в Node без браузера.

## Поток данных

```text
Пользователь
   │  клик по иконке (popup)     правый клик → меню     Alt+Shift+F / Alt+Shift+G
   ▼                                ▼                       ▼
popup (src/popup)               service worker (src/background)  (chrome.commands)
   │  activeTab: chrome.scripting.executeScript(content.js)      │
   │  chrome.tabs.sendMessage({type:'ff:fill', origin:'popup'})  │
   ▼                                                             │
content script (src/content)  ◄──────────  ff:fill {origin:'menu'} / 'hotkey' ◄┘
   │  1. settings из chrome.storage.local
   │  2. проверка подтверждения домена (для menu — оверлей подтверждения)
   │  3. fillPage(): discovery → guards → classify → plan → strategies
   │  4. бейдж «ТЕСТОВЫЕ ДАННЫЕ · Dummy Deck» (shadow DOM)
   │  5. отчёт без значений
   ├──► ответ popup (ff:fill) ──► сохранение последнего отчёта (storage.local)
   └──► ff:report (service worker) ──► бейдж иконки (T / ? / !), session-отчёт
```

### Разрешения и доступ к вкладке

- В манифесте только `activeTab`, `storage`, `scripting`, `contextMenus`; горячие клавиши объявлены в `commands` (`fill-form` Alt+Shift+F, `fill-new-seed` Alt+Shift+G) и дополнительных разрешений не требуют.
- `activeTab` выдаётся браузером на время жеста пользователя (клик по иконке, пункт контекстного меню или команда). Content-скрипт внедряется по требованию через `chrome.scripting.executeScript`.
- Из-за этого нет постоянного доступа к вкладкам: после навигации или закрытия popup доступ теряется, и каждое заполнение — это новый явный клик. Это плата за приватность.
- E2E-сборка (`scripts/build-e2e.mjs`) добавляет в манифест только `host_permissions: ["http://127.0.0.1/*"]`, чтобы автотест мог внедрять скрипт без жеста пользователя. Поставляемая сборка `dist/` этого разрешения не содержит, это проверяет `npm run check:security`.

## Слои

### `src/core` — чистый движок (без DOM и chrome)

| Модуль | Назначение |
| --- | --- |
| `hash.ts`, `rng.ts` | `cyrb128` + `sfc32`; детерминированный PRNG. `fieldRng(seed, profileId, fieldKey)` даёт независимый поток на поле. `randomSeed()` использует `crypto.getRandomValues` (CSPRNG) для кнопки «Случайный». |
| `persona.ts` | «Единая персона» для валидных профилей (`ru-valid`, `en-valid`): `getPersona(profileId, seed, now)` детерминированно строит согласованный набор данных (ФИО, email, логин, телефон, адрес, банк, карта, документы, автомобиль) из потока `persona`. Персона кэшируется по `profileId|seed|год` (не больше 32 записей); `now` влияет только на срок действия карты. `edge-cases` персону не использует. |
| `data/dict.ts`, `data/dict.en.ts` | Словари RU и EN: имена, фамилии, отчества, города, улицы, организации, email-домены (только зарезервированные `example.*`, `mail.example`, `test.example`), банки-эмитенты, страховые компании, марки автомобилей, WMI VIN, форматы номеров. |
| `data/countries.ts`, `data/states.ts` | Справочники для семантического выбора: ~150 стран (`findCountry` понимает код, название и примечания в скобках) и 50 штатов США + DC (`findUsState`, код ↔ название). |
| `validators/ru.ts` | Контрольные суммы ИНН (10/12), СНИЛС, ОГРН/ОГРНИП; функции дописывания и порчи контрольных цифр для Edge-cases. |
| `validators/intl.ts` | Международные проверки и дописывание контрольных цифр: Луна (`luhnCheckDigit`, `completeLuhn`, `isValidLuhn`), VIN (`vinCheckDigit`, `isValidVin`), IBAN (`ibanCheckDigits`, `buildIban`, `isValidIban`), SWIFT (`isValidSwift`), ABA routing (`routingCheckDigit`, `completeRouting`, `isValidRouting`), SSN (`isValidSsnFormat`), UK NINO (`isValidUkNino`), US-телефон и паспорт. |
| `generators/types.ts` | Контракт генератора (`GeneratorContext` с `persona` и `now`, `ValueGenerator`), `fitMaxLength`, `formatDate` (ISO для `input[type=date]`, `DD.MM.YYYY` для RU, `MM/DD/YYYY` для EN), `addMonths`, `formatCardNumber` (маска групп из `placeholder`). |
| `generators/ru.ts`, `generators/en.ts` | Генераторы RU и EN, читающие данные из персоны: ФИО, адреса по частям, телефон по частям, даты, карта, автомобиль, документы, банк. Общие для обоих профилей: `common:number`, `common:text`, `common:textarea`, `generatePassword`. В EN-генераторе штат отдаётся двухбуквенным кодом, если `maxLength === 2`, иначе полным названием. |
| `generators/edge.ts` | Пограничные значения: XSS/SQL/Unicode/длинные строки, битые контрольные суммы, несуществующие даты, числа на границах `min`/`max`. Независимы от персоны. |
| `catalog.ts` | Реестр генераторов и профилей (`ru-valid`, `en-valid`, `edge-cases`), `VALID_TYPES`, `generateValue`. Отсутствие генератора у профиля — это ожидаемый `profile_missing`, а не ошибка. |
| `classify/classify.ts` | Правила «признаки поля → тип данных», управляются данными. Сильные признаки (`autocomplete`, `name`, `id`, `label`) имеют приоритет над примерами в `placeholder`/`aria-label`. Токены `autocomplete` (включая префиксы секций `billing`/`shipping` и части телефона/адреса/карты), шаблоны имён RoboForm (`02frstname`, `41ccnumber`, `42ccexp_mm`, `60pers_sex`, `61pers_ssn`, `68yy` и т. п.), контекстные подписи. `input[type=date]` с `autocomplete`, содержащим `bday`, классифицируется как `birthDate`. |
| `options.ts` | Чистый семантический подбор пункта списка по видимому тексту и атрибуту `value`: `matchOption(items, preferred, dataType)` → `matched {index, fallback}` / `no_options` / `not_found`. Заглушки отбрасываются; строгие типы (`country`, `countryName`, `ccExpMonth`, `ccExpYear`, `ccType`, `birthDay`, `birthMonth`, `birthYear`, `gender`, `title`) не угадывают (`not_found`), нестрогие (`city`, `addressLevel1`, `addressLevel3`, `date`) при отсутствии значения выбирают первый реальный пункт с `fallback: true`. |
| `plan/plan.ts` | План заполнения: детерминированное значение и признак для каждого поля; `profile_missing` для типа без генератора; поле «повторите пароль» получает значение первого пароля. Валидные профили используют одну персону на весь план. |

### `src/shared` — общие типы и тексты

`fields.ts` (DataType, ControlKind, FieldDescriptor), `result.ts` (FillStatus, ReasonCode, FillReport, счётчики), `protocol.ts` (сообщения и их валидаторы), `reasons.ru.ts` (русские подписи статусов, причин и пользовательских ошибок).

### `src/content` — content script

| Модуль | Назначение |
| --- | --- |
| `discover.ts` | Обход light DOM, открытых shadow root и same-origin iframe. Собирает `FieldDescriptor` только из структурных атрибутов и текста подписей (не из значений). Подпись ищется по порядку: `aria-label` → `aria-labelledby` → связанный `<label>` → оборачивающий `<label>` → `placeholder` → `title` → контекстная подпись рядом с полем (до 2 предыдущих соседей, до 80 символов, без вложенных контролов) → `name`/`id`. Одноимённые radio в одной форме/области видимости группируются в одного кандидата (`Candidate.members`), подпись группы — `fieldset > legend` → `aria-label`/`aria-labelledby` → контекстная подпись → `name`. Ключ поля — область видимости и структурная сигнатура (`name`/`id`/`autocomplete`/`label`/`placeholder`), без зависимости от позиции среди других полей. Закрытый Shadow DOM и кросс-доменные (в т. ч. sandbox) iframe попадают в отчёт как `closed_shadow` / `cross_origin_iframe`. |
| `guards.ts` | CAPTCHA-контейнеры/фреймы, `file`, `hidden`, неподдерживаемые типы, `disabled`, `readonly`, `select[multiple]` — в этом порядке; каждому пропуску соответствует причина в отчёте. Для radio-группы guards применяются к группе целиком: CAPTCHA — если затронут любой вариант, `hidden`/`disabled` — если скрыты/отключены все варианты. |
| `dom/visibility.ts`, `dom/wait.ts` | Проверка видимости; `waitFor` с наблюдателем и жёстким таймаутом. |
| `dom/write.ts` | Запись через нативный сеттер `HTMLInputElement.prototype.value`, `HTMLTextAreaElement.prototype.value`, `HTMLSelectElement.prototype.selectedIndex`, `checked`; диспетчеризация `input`/`change` с `bubbles`, `cancelable`, `composed`. `contenteditable` пишется через `textContent`. Во время запуска ведётся журнал успешно записанных полей (`beginWriteLog`/`endWriteLog`); `clearWrittenFields` сбрасывает только их: текст — в `''`, `range` — к `min` (или `'0'`), `color` — к `#000000`, `select` — к первому пункту, чекбоксы/radio снимаются. Значения полей не читаются. |
| `dom/safe-click.ts` | `clickRefusal` / `safeClick`: разрешены только виджеты (`role` ∈ combobox/option/menuitem/menuitemradio/menuitemcheckbox/treeitem или `aria-haspopup/aria-expanded/aria-controls`) и элементы-опции; запрещены `A`, `AREA`, `SUMMARY`, submit/reset-кнопки, обычные `BUTTON`/`INPUT`, `role=button|link` без признаков виджета и элементы внутри кнопки. |
| `strategies/text.ts` | Текстовые поля, `textarea`, `contenteditable`. |
| `strategies/choices.ts` | Чекбоксы-согласия и нативный `<select>`: `chooseSelectOption` берёт видимый текст и атрибут `value` (`getAttribute`, не `.value`) и передаёт их в `matchOption`. `not_found` → `skipped: option_not_found`, `no_options` → `skipped: no_options`, `fallback` → `filled` с пометкой «Значение профиля отсутствует в списке — выбран доступный вариант». |
| `strategies/radio.ts` | Radio-группа как один кандидат: для `gender`/`title` — строгое сопоставление с персоной через `matchOption` (`option_not_found`, если варианта нет), для `choice` и `edge-cases` — детерминированный выбор `fieldRng(seed, profileId, fieldKey)` среди доступных вариантов. Запись — нативным сеттером `checked` + `input`/`change`, без `safeClick`. Текст выбранного варианта (не значение) попадает в `detail` отчёта. |
| `strategies/combobox.ts` | ARIA-combobox: безопасный клик по триггеру → ожидание listbox → ожидание опций (асинхронные списки) → выбор через тот же `matchOption` по `dataType` → ожидание закрытия. При отсутствии подходящего пункта — закрытие через Escape и `skipped: option_not_found`; пустой список — `no_options`. Ограничено таймаутами `openMs`/`optionsMs`/`closeMs` и общим бюджетом `comboboxMs`. Виртуализированные списки определяются и пропускаются (`virtualized_widget`). |
| `rules.ts` | Сопоставление пользовательских правил с кандидатами: сначала по стабильному `fieldKey`, затем `selector` как запасной вариант — только если CSS-селектор (через `matches`, в `try/catch`) совпадает ровно с одним кандидатом без совпадения по ключу. Отключённые правила игнорируются. |
| `engine.ts` | `fillPage`: discovery → plan → сопоставление правил → бейдж → цикл по полям с изоляцией ошибок, дедлайном `totalMs` и `withTimeout` на стратегию → отчёт. Порядок для каждого поля: guards → правило → классификация → генератор персоны. Правило может заполнить нераспознанное поле (`dataType: null`: текстовые контролы и `textarea` получают `text`, `select`/`combobox` — `text`, radio — `choice`, чекбокс — `consent`), но не обходит guards; в отчёте помечается `source: 'rule'` без значения. Неизвестный генератор в правиле → `skipped: rule_invalid`. Поля с `skipReason: 'profile_missing'` получают `skipped: profile_missing` без запуска стратегии. Опция `dryRun` (для `ff:preview`) пропускает бейдж и запись, но возвращает тот же отчёт с `dryRun: true` и запланированными статусами. Не выбрасывает исключений наружу. |
| `overlay.ts` | Бейдж и панель подтверждения в открытом shadow root, только `textContent`/CSSOM; хост picker'а (`data-dummydeck-ui="picker"`) не затирает бейдж и панель подтверждения. |
| `picker.ts` | Выбор поля на странице: подсветка по `getBoundingClientRect` (в т. ч. для radio-группы — объединяющая рамка), перехват клика/наведения на фазе capture с `preventDefault`/`stopPropagation` (клики по ссылкам и кнопкам не доходят до страницы), панель в shadow DOM: подпись, режим «генератор»/«фиксированное значение», генератор из каталога, значение (до 5000 символов), «Сохранить»/«Отмена», Esc. Для поля с guard сохранение заблокировано с пояснением. Параметры формы читаются через `FormData`, значения полей страницы — никогда. Селектор для правила строится только если он уникален в своём root (уникальный `name`, простой `id`, затем короткий структурный путь). Все слушатели и таймеры снимаются в `dispose()`. |
| `index.ts` | Синглтон content-скрипта: приём сообщений (`ff:ping`, `ff:fill`, `ff:preview`, `ff:clear`, `ff:pick`), проверка подтверждения домена, сохранение настроек, запуск заполнения, dry-run (`handlePreview` — без подтверждения домена, без уведомления и без сохранения отчёта), очистка записанного (`handleClear` — только список полей последнего запуска на том же URL, хранится в памяти вкладки), запуск picker'а и сохранение правила в `rules` по hostname (перечитывая настройки перед записью; повторное сохранение для того же `fieldKey` заменяет правило), уведомление service worker. Открытый picker закрывается при запуске заполнения или нового picker'а. |

Таймауты по умолчанию: `totalMs = 12 000`, `comboboxMs = 4 000`; у ожиданий combobox — `openMs = 1500`, `optionsMs = 1500`, `closeMs = 600`. Таймаут ответа popup → content — 20 000 мс.

### `src/platform` — платформенный слой

Единственное место, где вызывается `chrome.*`:

- `browser.ts` — `injectContent`, `sendToContent` (с таймаутом), `getActiveTab`, `isRestrictedUrl`, `hostnameFromUrl`, бейджи, регистрация контекстного меню, `saveSessionReport`.
- `storage.ts` — версионированная схема `dummydeck:settings` (`schemaVersion: 3`: `profileId`, `seed`, `confirmedDomains: { hostname: timestamp }`, `rules: { hostname: FieldRule[] }`, `ruleSets: { hostname: RuleSet[] }`, `activeSetId: { hostname: id }`, `license`, `trialStartedAt`), `dummydeck:settings`, `dummydeck:lastReport`, `dummydeck:sessionReport` (одноразовая миграция из `fillforge:settings`/`fillforge:lastReport`/`fillforge:sessionReport` при первом чтении); санитизация недоверенных данных, `StorageError` с видом `read`/`write`, восстановление повреждённых настроек. При чтении данных v1/v2 выполняется миграция с сохранением `profileId`, `seed` и `confirmedDomains` и перезаписью в новом формате. `rules` хранятся по hostname: пользовательские правила полей (`src/core/rules/model.ts` — `{ fieldKey, selector?, label, mode: 'generator' | 'fixed', generatorId?, value?, enabled }`, значение до 5000 символов, неизвестные ключи отбрасываются, лимита на число правил нет), именованные наборы правил `ruleSets` и активный набор `activeSetId` (отсутствие = набор по умолчанию). `license` — активированный ключ с раскодированным payload (подпись всегда перепроверяется модулем Pro), `trialStartedAt` — одноразовый локальный старт триала. Генератор правила в хранилище не обязан существовать в каталоге (строгая проверка — при импорте и в движке).

`storage.sync` не используется: данные не покидают устройство.

### `src/popup` и `src/background`

- Popup: `state.ts` (модель состояния), `render.ts` (рендер только через `createElement`/`textContent`, хуки `data-testid` для e2e), `controller.ts` (загрузка настроек, активная вкладка, подтверждение домена, внедрение, отправка запроса, сохранение отчёта, бейдж, запуск picker'а по `ff:pick` с закрытием popup, раздел «Правила сайта»: вкл/выкл и удаление правил текущего hostname без показа фиксированных значений, секция лицензии, кнопки «Проверить страницу» (`previewOnActiveTab`, dry-run без сохранения отчёта) и «Очистить заполненное» (`onClearFilled`, сообщение о числе очищенных полей)), `license-view.ts` (view-model состояний лицензии/триала/demo), `main.ts`. Кнопка «Выбрать поле на странице» доступна на любом обычном сайте, подтверждение домена для создания правила не требуется. Для dry-run отчёт отрисовывается отдельно: без кнопок экспорта, строки session-отчёта и с пометкой «Проверка (dry-run)».
- Service worker: контекстное меню → внедрение → `ff:fill` с `origin: 'menu'`; `chrome.commands.onCommand` → `fill-form` запускает заполнение с сохранёнными профилем и seed, `fill-new-seed` сначала сохраняет новый случайный seed; приём `ff:report` → бейдж вкладки и `storage.session`; `ff:confirmed`. Бизнес-логики заполнения в нём нет.

## Протокол сообщений

| Сообщение | Откуда → куда | Ответ |
| --- | --- | --- |
| `ff:ping` | popup → content | `pong` с hostname и версией |
| `ff:fill` `{profileId, seed, origin}` | popup / service worker → content | `fill` с отчётом, `pending` (идёт заполнение или ждём подтверждения на странице), `error` с кодом и русским текстом |
| `ff:preview` `{profileId, seed}` | popup → content | `fill` с планом (`dryRun: true`) или `error`; ничего не записывается на страницу и не сохраняется |
| `ff:clear` | popup → content | `cleared` `{cleared, total, message}` — очищены только поля последнего запуска на том же URL |
| `ff:pick` | popup → content | `pick` с подсказкой (picker запущен на странице; popup закрывается), `error` с кодом и русским текстом. Правило сохраняется уже на странице, когда пользователь нажимает «Сохранить» в панели picker'а |
| `ff:report` `{report}` | content → service worker | обновляет бейдж и session-отчёт |
| `ff:confirmed` `{hostname}` | content → service worker | подтверждение |

### `src/pro` — Pro-модули (source-available, `LICENSE-PRO`)

| Модуль | Назначение |
| --- | --- |
| `publicKey.ts` | Публичный SPKI-ключ ECDSA P-256, сгенерированный `scripts/license/keygen.mjs`. Приватный ключ в репозитории отсутствует (`.secrets/` в `.gitignore`). |
| `license.ts` | Офлайн-проверка ключей `DD1-<base64url(payload)>.<base64url(signature)>` через WebCrypto (`crypto.subtle.verify`, ECDSA P-256 + SHA-256, подпись в формате raw r‖s). Разбор и структурная проверка payload, проверка подписи и срока, статус триала (`TRIAL_DAYS = 14`), единый снимок доступа (`evaluateAccess`: действующая лицензия Pro/Team → demo-лицензия → локальный триал → бесплатный режим). Ошибка или отсутствие WebCrypto даёт статус `unsupported` и не блокирует ядро. |
| `report-export.ts` | Экспорт отчёта заполнения в JSON (`dummydeck.report/v1`) и CSV без значений полей: whitelist метаданных, защита CSV от formula-injection, локальное скачивание через `Blob` и `URL.createObjectURL` (без сети). |

**Коммерческая граница.** Ядро (`src/core`, `src/content`, `src/popup`, `src/platform`, `src/shared`) распространяется под MIT. Каталог `src/pro/` и выданные лицензионные ключи — под `LICENSE-PRO` (source-available: чтение, изучение и некоммерческая оценка разрешены; коммерческое использование требует действующей Pro/Team-лицензии). Публичный репозиторий упрощает аудит безопасности, а коммерческая защита обеспечивается лицензией и подписанными ключами, а не закрытостью исходников.

### Коммерческая упаковка (вне бандла расширения)

Следующие каталоги не входят в `dist/` и `release/*.zip`, не меняют разрешения и не исполняются в браузере:

- `docs/monetization.md`, `docs/pricing.md` — модель open-core, цены, ручной процесс покупки, возвраты, риски.
- `docs/privacy.md` и `PRIVACY.md` — политика конфиденциальности (полная и краткая для магазинов); `site/privacy.html` — HTML-версия для GitHub Pages.
- `docs/store-submission.md`, `store-assets/` — тексты листинга RU/EN, single purpose, обоснование разрешений, иконки 16/32/48/128 (копии `public/icons/`), promo-плитка 440×280 (`scripts/make-promo.mjs`, `npm run promo`), скриншоты 1280×800.
- `site/` — статический лендинг (`index.html`, `privacy.html`, `site.css`, локальные `screenshots/`): system-шрифты, ноль внешних ресурсов и инлайн-кода; проверяется сканером (`site:external-resource`, `site:missing-resource`, `network:css-resource`, `site:inline-code`). Деплой — `.github/workflows/pages.yml` (официальные `actions/configure-pages`, `actions/upload-pages-artifact`, `actions/deploy-pages`).
- `.github/ISSUE_TEMPLATE/license.yml` и `config.yml` — форма «Запрос лицензии» для ручной продажи.
- `homepage_url` в `src/manifest.json` — публичная ссылка на лендинг; единственный URL в поставляемом манифесте, расширением не запрашивается (точечное исключение в сканере).

### Лицензия в popup

- `src/popup/license-view.ts` — чистый view-model: состояния «Бесплатная версия», «Pro активен» (до даты, места, имя), «DEMO-лицензия», «Пробный период Pro» (осталось дней), «Срок лицензии истёк», «Лицензия недействительна», «Не удалось проверить ключ».
- `controller.ts`: `refreshLicense()` перепроверяет сохранённый ключ при каждом открытии popup (подпись не доверяется storage), `onActivateLicense()` проверяет ключ офлайн, сохраняет `StoredLicense` через `setLicense` и показывает русское сообщение; `onStartTrial()` вызывает `startTrial` (существующая дата старта не перезаписывается); `onRemoveLicense()` удаляет ключ с устройства. Ключ никогда не выводится как текст — только в поле ввода. Часы (`now`) и верификатор (`verifyKey`) инжектируются для тестов; в продакшене всегда используется встроенный публичный ключ.
- Бесплатное ядро не зависит от лицензии: любая ошибка проверки приводит к состоянию «Бесплатная версия», заполнение форм продолжает работать.

### Скрипты лицензирования

- `scripts/license/keygen.mjs` — генерирует пару ECDSA P-256 (`prime256v1`): публичный ключ в `src/pro/publicKey.ts` (или `--out-public`), приватный — в `.secrets/license-private-key.pem` (или `--out-private`); существующий приватный ключ не перезаписывается без `--force`.
- `scripts/license/issue.mjs` — выпускает ключ: `--edition pro|team|demo --name <имя> --seats <n> --days <n>` или `--exp YYYY-MM-DD`; `--id`, `--iat`, `--key`, `--json`. Подписывает `base64url(payloadJSON)` через `sign('sha256', …, dsaEncoding: 'ieee-p1363')` — ровно то, что проверяет WebCrypto. Payload валидируется тем же `sanitizeLicensePayload`, что и в расширении.
- Публичный demo-ключ (README) выпущен реальным приватным ключом из `.secrets/`: `edition: demo`, `exp: 2030-12-31`, `id: demo-2026-public`.

### Обмен наборами правил и экспорт отчёта (Pro)

- `src/core/rules/serialize.ts` — формат `dummydeck.rules/v1` (`{ format, exportedAt, hostname, ruleSet: { id, name, rules } }`). `serializeRuleSetFile` пишет детерминированный JSON с явным whitelist полей; `parseRuleSetFile` — строгий разбор: проверка маркера формата, `hostname`, `exportedAt`, `id` (включая зарезервированный `default`), имени набора (до 80 символов) и каждого правила (`sanitizeFieldRule(..., { strict: true, isKnownGenerator })`, лимит значения 5000 символов, неизвестные генераторы отклоняются, дубли `fieldKey` отклоняются, неизвестные ключи отбрасываются). Ошибки — русские сообщения с номером правила и **без** значений. `mergeRuleLists` объединяет правила по `fieldKey` (импортируемое правило заменяет существующее на месте, новые добавляются в конец).
- `src/platform/storage.ts` — `planRuleSetImport` (конфликт по `id`/имени/набору по умолчанию, без изменения настроек) и `applyRuleSetImport` (новый набор создаётся и становится активным; при конфликте — режим «заменить» или «объединить»; импорт набора по умолчанию переключает активный набор на него).
- `src/pro/report-export.ts` — `sanitizeReportForExport` (whitelist метаданных, без значений полей), `reportToJson` (`dummydeck.report/v1`), `reportToCsv` (колонки `fieldKey, label, dataType, status, reason, detail, frame, source`, CRLF, BOM при скачивании), защита от formula-injection (`defuseCsvCell`: ведущие `= + - @ \t \r` получают префикс `'`), `reportFilename`/`safeHostForFilename`/`fileTimestamp`, `downloadTextFile` и `downloadReport` (`Blob` + `URL.createObjectURL` + временный `a[download]` + `URL.revokeObjectURL`, без сети и `chrome.downloads`).
- Popup: под списком наборов (`set-list`, `set-select`, `set-item`) — переключатель активного набора (набор по умолчанию доступен всегда, переход на именованный набор — Pro), создание (`set-name-input`/`set-create`), переименование (`set-rename*`), дублирование (`set-duplicate`) и удаление (`set-delete`) именованных наборов, экспорт активного набора (`export-rules`) и панель импорта (`toggle-import`, `import-input`, `import-mode-merge`/`import-mode-replace`, `import-rules`), сообщения в `rules-message`. В секции отчёта — `export-report-json`/`export-report-csv` и `report-message`. Все Pro-действия при отсутствии доступа показывают русское сообщение «Доступно в Pro — активируйте ключ или начните пробный период.» (`PRO_REQUIRED_TEXT`) и ничего не сохраняют и не скачивают. Сохранённые ранее именованные наборы после окончания Pro остаются видны, но не изменяются и не активируются.
- Все входящие сообщения валидируются (`isContentRequest`, `isRuntimeNotification`, `isContentResponse`).

## Отчёт

`FillReport` содержит только метаданные: hostname (без пути и query), профиль, seed, время, длительность, счётчики и список полей `{fieldKey, label, dataType, status, reason, detail?, frame, source?}`, где `source: 'rule'` означает, что значение создано пользовательским правилом. Сгенерированные значения и значения правил в отчёт не попадают. Подписи берутся со страницы, очищаются от управляющих символов и обрезаются до 80 символов.

### Пользовательские правила полей

- Правило привязано к hostname и адресует поле по стабильному `fieldKey` (`${scope}:${signature}`), с необязательным CSS-селектором как запасным вариантом. Правила применяются после guards и до классификатора; для генераторного режима значение даёт генератор из каталога (`ru:*`, `en:*`, `common:*`, `edge:*`), для фиксированного — строка пользователя. Списки (`select`, radio, ARIA-combobox) при правиле не используют запасной первый вариант: если точного/семантического совпадения нет, поле получает `skipped: option_not_found`.
- Значения правил живут только в `chrome.storage.local` и в полях страницы: в отчёт, логи, DOM оверлеев и `session`-отчёт они не попадают.

## Тестирование

- **Unit/DOM (Vitest + jsdom):** 22 файла, 564 теста: `rng`, `validators` (RU и международные: Луна, VIN, IBAN, SWIFT, ABA, SSN, NINO), `classify` (autocomplete-токены, RoboForm-имена, контекстные подписи, `date`+`bday`), `options` (семантический подбор пунктов), `select-options` (нативные списки и combobox), `core` (персона, генераторы RU/EN, детерминизм, `profile_missing`), `engine` (30 сценариев: формы, edge-cases, guards, CAPTCHA, submit-ловушки, shadow DOM/iframe, combobox, таймауты, устойчивость), `radio` (16 сценариев radio-групп), `rules` и `rules-engine` (санитайз правил, хранилище v3 и миграция v1/v2, сопоставление по ключу/селектору, приоритет guard → правило → классификация → персона, фиксированные и генераторные правила, строгий выбор опций, отсутствие значений в отчёте), `picker` (подсветка, перехват кликов, панель, сохранение генератора/фиксированного значения, guard-поля, radio-группа, Esc, перезапуск и очистка слушателей, построение уникального селектора), `write-only` (подмена сеттеров на прототипах, чтобы поймать любое чтение значений), `overlay`, `storage` (включая миграцию `fillforge:*` и `fillforge.rules/v1`), `popup` (включая кнопку «Выбрать поле на странице», «Проверить страницу», «Очистить заполненное», раздел «Правила сайта», секцию лицензии: активация, истёкшая лицензия, demo-ключ, триал, ошибки проверки, а также наборы правил, импорт/экспорт и экспорт отчёта с Pro-гейтами), `rules-serialize` (формат `dummydeck.rules/v1`: сериализация, строгий разбор, лимит значения, неизвестные генераторы и ключи, дубли, слияние, планирование импорта), `report-export` (whitelist метаданных, JSON/CSV, formula-injection, локальное скачивание), `content-runtime` (включая `ff:pick`, `ff:preview`, `ff:clear`, проверку смены URL и сохранение правила в хранилище v3), `license` (формат и разбор ключей, подмена payload, ECDSA P-256 через WebCrypto на тестовом ключе из `tests/fixtures/license`, отклонение ключа, подписанного другим ключом, истёкшие ключи, отсутствие WebCrypto, локальный отсчёт триала, снимок доступа), `license-scripts` (keygen/issue, отказ перезаписывать приватный ключ, отсутствие приватного материала в `src/pro/publicKey.ts`), `background`, `manifest`.
- **E2E (Playwright):** `tests/e2e/fill.spec.ts` (10 сценариев) поднимает Chromium с распакованным `dist-e2e`, открывает демо-страницу и офлайн-фикстуры (`tests/fixtures/pages/`: RoboForm all-fields, Mozilla `basic_cc`, `basic_cc_2`, `layout_cc`, `autocomplete-all` — собственная разметка по мотивам реальных страниц, без внешних ресурсов) и проверяет: поток popup с подтверждением домена, отчёт и отсутствие утечек значений, заполнение всех типов полей, персона RU (карта, банк, документы, автомобиль с контрольными суммами и ожидаемые `profile_missing`), персона EN (английские данные, SSN, код штата при `maxlength=2`), фикстуры без `autocomplete` (EN заполняет SSN и select-даты по подписям, RU пропускает SSN), нетрогание CAPTCHA/файлов/кнопок и нулевые счётчики отправки на всех трёх формах, Edge-cases без исполнения разметки, детерминизм seed, поток контекстного меню с оверлеем, dry-run + time/month/range/color + «Очистить заполненное», отказ на запрещённой странице; сохраняет скриншоты в `docs/screenshots/`, включая `demo-before.png`.
- **E2E Pro и правила (`tests/e2e/pro.spec.ts`, 6 сценариев):** picker до подтверждения домена (подсказки, перехват кнопок страницы, панель правила, guard-поля, Esc и отмена), сохранение генераторного и фиксированного правил с заменой по `fieldKey`, скрытие значения правила в popup и применение правила при заполнении (`source: 'rule'` в отчёте, значение не попадает в отчёт и storage), Pro-гейты без лицензии (наборы, импорт/экспорт, экспорт отчёта), активация demo-ключа, удаление ключа, недействительные ключи и одноразовый триал, наборы правил под Pro (создание, переключение, дублирование, переименование, удаление, экспорт и импорт с конфликтами и ошибками), экспорт отчёта JSON/CSV (BOM, без значений, защита от formula-injection). Этот же файл генерирует 8 скриншотов листинга 1280×800 в `store-assets/screenshots/`.

## Расширение

- **Новый тип данных:** добавить `DataType` в `shared/fields.ts`, правило в `RULES` классификатора, генераторы в `ru.ts`/`en.ts`/`edge.ts`, зарегистрировать в `VALID_TYPES` и в таблицах профилей `catalog.ts`. Для типа, которого нет в профиле, движок сам вернёт `profile_missing`.
- **Новый профиль:** добавить объект `Profile` в `buildProfiles` каталога — движок и UI подхватят его из реестра.
- **Новый контрол:** реализовать `FillStrategy` (`supports` + `fill`) и зарегистрировать в `strategies/index.ts`; при необходимости расширить `detectControl` в `discover.ts`.
- **Новый режим правила:** расширить `RuleMode` в `src/core/rules/model.ts`, `resolveRuleValue` в `src/core/rules/apply.ts` и UI picker; хранилище и движок менять не нужно.
- **Другой браузер:** заменить реализацию `src/platform/*` (например, на `browser.*` WebExtension API); `core`, `shared` и большая часть `content` от браузера не зависят.
