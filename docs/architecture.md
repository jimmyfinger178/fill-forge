# Архитектура FillForge

## Цели

1. **Безопасность по умолчанию:** код, работающий со страницей, физически не умеет читать пользовательские значения, отправлять формы, кликать опасные элементы и ходить в сеть.
2. **Честность:** каждое поле формы получает типизированный результат (`filled | skipped | unknown`) с причиной; молчаливых пропусков нет.
3. **Расширяемость:** новый тип данных — это правило классификатора + генератор; новый вид контрола — стратегия; новый профиль — запись в каталоге. Движок при этом не меняется.
4. **Изолированное ядро:** `src/core` не знает про DOM и `chrome.*` и тестируется в Node без браузера.

## Поток данных

```text
Пользователь
   │  клик по иконке (popup)                правый клик → контекстное меню
   ▼                                        ▼
popup (src/popup)                       service worker (src/background)
   │  activeTab: chrome.scripting.executeScript(content.js)
   │  chrome.tabs.sendMessage({type:'ff:fill', origin:'popup'})
   ▼
content script (src/content)  ◄──────────  ff:fill {origin:'menu'}
   │  1. settings из chrome.storage.local
   │  2. проверка подтверждения домена (для menu — оверлей подтверждения)
   │  3. fillPage(): discovery → guards → classify → plan → strategies
   │  4. бейдж «ТЕСТОВЫЕ ДАННЫЕ · FillForge» (shadow DOM)
   │  5. отчёт без значений
   ├──► ответ popup (ff:fill) ──► сохранение последнего отчёта (storage.local)
   └──► ff:report (service worker) ──► бейдж иконки (T / ? / !), session-отчёт
```

### Разрешения и доступ к вкладке

- В манифесте только `activeTab`, `storage`, `scripting`, `contextMenus`.
- `activeTab` выдаётся браузером на время жеста пользователя (клик по иконке или пункту контекстного меню). Content-скрипт внедряется по требованию через `chrome.scripting.executeScript`.
- Из-за этого нет постоянного доступа к вкладкам: после навигации или закрытия popup доступ теряется, и каждое заполнение — это новый явный клик. Это осознанный компромисс в пользу приватности.
- E2E-сборка (`scripts/build-e2e.mjs`) добавляет в манифест только `host_permissions: ["http://127.0.0.1/*"]`, чтобы автотест мог внедрять скрипт без жеста пользователя. Поставляемая сборка `dist/` этого разрешения не содержит, это проверяет `npm run check:security`.

## Слои

### `src/core` — чистый движок (без DOM и chrome)

| Модуль | Назначение |
| --- | --- |
| `hash.ts`, `rng.ts` | `cyrb128` + `sfc32`; детерминированный PRNG. `fieldRng(seed, profileId, fieldKey)` даёт независимый поток на поле, поэтому добавление поля не сдвигает значения остальных. `randomSeed()` использует `crypto.getRandomValues` (CSPRNG) для кнопки «Случайный». |
| `data/dict.ts` | Словари: имена, фамилии, отчества, города, улицы, организации, email-домены (только зарезервированные `example.*`, `mail.example`, `test.example`), префиксы индексов. |
| `validators/ru.ts` | Контрольные суммы ИНН (10/12), СНИЛС, ОГРН/ОГРНИП; функции дописывания и порчи контрольных цифр для Edge-cases. |
| `generators/ru.ts` | Реалистичные генераторы RU и общие (`url`, `number`, `text`, `textarea`). |
| `generators/edge.ts` | Пограничные значения: XSS/SQL/Unicode/длинные строки, битые контрольные суммы, несуществующие даты, числа на границах `min`/`max`. |
| `catalog.ts` | Реестр генераторов и профилей (`ru-valid`, `edge-cases`), `generateValue`. |
| `classify/classify.ts` | Правила «признаки поля → тип данных», управляются данными. Сильные признаки (`name`, `id`, `label`, `autocomplete`) имеют приоритет над примерами в `placeholder`/`aria-label`. |
| `plan/plan.ts` | План заполнения: детерминированное значение и признак для каждого поля; поле «повторите пароль» получает значение первого пароля. |

### `src/shared` — общие типы и тексты

`fields.ts` (DataType, ControlKind, FieldDescriptor), `result.ts` (FillStatus, ReasonCode, FillReport, счётчики), `protocol.ts` (сообщения и их валидаторы), `reasons.ru.ts` (русские подписи статусов, причин и пользовательских ошибок).

### `src/content` — content script

| Модуль | Назначение |
| --- | --- |
| `discover.ts` | Обход light DOM, открытых shadow root и same-origin iframe. Собирает `FieldDescriptor` только из структурных атрибутов и текста подписей (не из значений). Закрытый Shadow DOM и кросс-доменные (в т. ч. sandbox) iframe попадают в отчёт как `closed_shadow` / `cross_origin_iframe`. |
| `guards.ts` | CAPTCHA-контейнеры/фреймы, `disabled`, `readonly`, скрытые поля, `file`, неподдерживаемые типы. |
| `dom/visibility.ts`, `dom/wait.ts` | Проверка видимости; `waitFor` с наблюдателем и жёстким таймаутом. |
| `dom/write.ts` | Запись через нативный сеттер `HTMLInputElement.prototype.value`, `HTMLTextAreaElement.prototype.value`, `HTMLSelectElement.prototype.selectedIndex`, `checked`; диспетчеризация `input`/`change` с `bubbles`, `cancelable`, `composed`. `contenteditable` пишется через `textContent`. |
| `dom/safe-click.ts` | `clickRefusal` / `safeClick`: разрешены только виджеты (`role` ∈ combobox/option/menuitem/menuitemradio/menuitemcheckbox/treeitem или `aria-haspopup/aria-expanded/aria-controls`) и элементы-опции; запрещены `A`, `AREA`, `SUMMARY`, submit/reset-кнопки, обычные `BUTTON`/`INPUT`, `role=button|link` без признаков виджета и элементы внутри кнопки. |
| `strategies/text.ts` | Текстовые поля, `textarea`, `contenteditable`. |
| `strategies/choices.ts` | Чекбоксы-согласия и нативный `<select>` (выбор по тексту опции, без чтения `.value`). Если нужного города нет в списке — выбирается доступный вариант с пометкой в отчёте. |
| `strategies/combobox.ts` | ARIA-combobox: безопасный клик по триггеру → ожидание listbox → ожидание опций (асинхронные списки) → выбор по тексту → ожидание закрытия. Ограничено таймаутами `openMs`/`optionsMs`/`closeMs` и общим бюджетом `comboboxMs`. Виртуализированные списки определяются и пропускаются (`virtualized_widget`). |
| `engine.ts` | `fillPage`: discovery → plan → бейдж → цикл по полям с изоляцией ошибок, дедлайном `totalMs` и `withTimeout` на стратегию → отчёт. Не выбрасывает исключений наружу. |
| `overlay.ts` | Бейдж и панель подтверждения в открытом shadow root, только `textContent`/CSSOM. |
| `index.ts` | Синглтон content-скрипта: приём сообщений, проверка подтверждения домена, сохранение настроек, запуск заполнения, уведомление service worker. |

Таймауты по умолчанию: `totalMs = 12 000`, `comboboxMs = 4 000`; у ожиданий combobox — `openMs = 1500`, `optionsMs = 1500`, `closeMs = 600`. Таймаут ответа popup → content — 20 000 мс.

### `src/platform` — платформенный слой

Единственное место, где вызывается `chrome.*`:

- `browser.ts` — `injectContent`, `sendToContent` (с таймаутом), `getActiveTab`, `isRestrictedUrl`, `hostnameFromUrl`, бейджи, регистрация контекстного меню, `saveSessionReport`.
- `storage.ts` — версионированная схема `fillforge:settings` (`schemaVersion: 1`, `profileId`, `seed`, `confirmedDomains: { hostname: timestamp }`), `fillforge:lastReport`, `fillforge:sessionReport`; санитизация недоверенных данных, `StorageError` с видом `read`/`write`, восстановление повреждённых настроек.

`storage.sync` не используется: данные не покидают устройство.

### `src/popup` и `src/background`

- Popup: `state.ts` (модель состояния), `render.ts` (рендер только через `createElement`/`textContent`, хуки `data-testid` для e2e), `controller.ts` (загрузка настроек, активная вкладка, подтверждение домена, внедрение, отправка запроса, сохранение отчёта, бейдж), `main.ts`.
- Service worker: контекстное меню → внедрение → `ff:fill` с `origin: 'menu'`; приём `ff:report` → бейдж вкладки и `storage.session`; `ff:confirmed`. Бизнес-логики заполнения в нём нет.

## Протокол сообщений

| Сообщение | Откуда → куда | Ответ |
| --- | --- | --- |
| `ff:ping` | popup → content | `pong` с hostname и версией |
| `ff:fill` `{profileId, seed, origin}` | popup / service worker → content | `fill` с отчётом, `pending` (идёт заполнение или ждём подтверждения на странице), `error` с кодом и русским текстом |
| `ff:report` `{report}` | content → service worker | обновляет бейдж и session-отчёт |
| `ff:confirmed` `{hostname}` | content → service worker | подтверждение |

Все входящие сообщения валидируются (`isContentRequest`, `isRuntimeNotification`, `isContentResponse`).

## Отчёт

`FillReport` содержит только метаданные: hostname (без пути и query), профиль, seed, время, длительность, счётчики и список полей `{fieldKey, label, dataType, status, reason, detail?, frame}`. Сгенерированные значения в отчёт не попадают. Подписи берутся со страницы, очищаются от управляющих символов и обрезаются до 80 символов.

## Тестирование

- **Unit/DOM (Vitest + jsdom):** `tests/rng`, `validators`, `classify`, `core`, `engine` (28 сценариев: формы, edge-cases, guards, CAPTCHA, submit-ловушки, shadow DOM/iframe, combobox, таймауты, устойчивость), `write-only` (подмена сеттеров на прототипах, чтобы поймать любое чтение значений), `overlay`, `storage`, `popup`, `content-runtime`, `background`, `manifest`.
- **E2E (Playwright):** `tests/e2e/fill.spec.ts` поднимает Chromium с распакованным `dist-e2e`, открывает демо-страницу и проверяет: поток popup с подтверждением домена, отчёт и отсутствие утечек значений, заполнение всех типов полей, нетрогание CAPTCHA/файлов/кнопок, Edge-cases без исполнения разметки, детерминизм seed, поток контекстного меню с оверлеем, отказ на запрещённой странице, и сохраняет скриншоты в `docs/screenshots/`.

## Расширение

- **Новый тип данных:** добавить `DataType` в `shared/fields.ts`, правило в `RULES` классификатора, генераторы в `ru.ts`/`edge.ts`, зарегистрировать в `catalog.ts`.
- **Новый профиль:** добавить объект `Profile` в `buildProfiles` каталога — движок и UI подхватят его из реестра.
- **Новый контрол:** реализовать `FillStrategy` (`supports` + `fill`) и зарегистрировать в `strategies/index.ts`; при необходимости расширить `detectControl` в `discover.ts`.
- **Другой браузер:** заменить реализацию `src/platform/*` (например, на `browser.*` WebExtension API); `core`, `shared` и большая часть `content` от браузера не зависят.
