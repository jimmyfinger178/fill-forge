// Human-readable Russian texts for every status, reason and user-facing error.
import type { FillStatus, ReasonCode, UserErrorCode } from './result';

export const STATUS_TEXT: Record<FillStatus, string> = {
  filled: 'Заполнено',
  skipped: 'Пропущено',
  unknown: 'Неизвестно',
};

export const REASON_TEXT: Record<ReasonCode, string> = {
  ok: 'Значение записано',
  unclassified: 'Не удалось распознать тип данных поля',
  unsupported_control: 'Тип элемента формы не поддерживается',
  file_input: 'Загрузка файлов не поддерживается',
  captcha: 'CAPTCHA не трогаем',
  hidden: 'Поле скрыто',
  disabled: 'Поле отключено',
  readonly: 'Поле доступно только для чтения',
  submit_control: 'Это кнопка отправки, а не поле',
  no_options: 'В списке нет доступных вариантов',
  profile_missing: 'В выбранном профиле нет данных для этого типа поля',
  closed_shadow: 'Закрытый Shadow DOM не поддерживается',
  cross_origin_iframe: 'Кросс-доменный iframe не поддерживается',
  virtualized_widget: 'Виртуализированный виджет не поддерживается',
  write_failed: 'Не удалось записать значение',
  write_unverified: 'Значение записано, но события не отработали — итог неизвестен',
  widget_not_opened: 'Виджет не открылся после клика',
  widget_timeout: 'Виджет не ответил вовремя',
  option_not_found: 'В списке нет подходящего варианта для этого поля',
  deadline_exceeded: 'Исчерпан общий лимит времени заполнения',
  unreachable_frame: 'Содержимое фрейма недоступно',
  domain_not_confirmed: 'Домен не подтверждён',
  unknown_error: 'Непредвиденная ошибка',
  rule_invalid: 'Правило поля не может быть применено',
};

export const PROFILE_TITLE_FALLBACK = 'Профиль';

export const USER_ERROR_TEXT: Record<UserErrorCode, string> = {
  no_active_tab: 'Не удалось определить активную вкладку. Переключитесь на вкладку с формой и попробуйте снова.',
  restricted_page: 'На этой странице расширениям запрещено работать (например, chrome:// или страница другого расширения). Откройте обычную веб-страницу или демо-страницу Dummy Deck.',
  injection_failed: 'Не удалось подключиться к странице. Обновите вкладку и попробуйте снова.',
  content_unreachable: 'Скрипт Dummy Deck не отвечает на странице. Обновите вкладку и попробуйте снова.',
  storage_read_failed: 'Не удалось прочитать настройки расширения. Попробуйте ещё раз.',
  storage_write_failed: 'Не удалось сохранить настройки расширения. Проверьте свободное место и попробуйте ещё раз.',
  invalid_profile: 'Выбранный профиль не найден. Обновите страницу расширения.',
  invalid_seed: 'Некорректный seed. Используйте буквы, цифры, дефис или подчёркивание (до 64 символов).',
  domain_not_confirmed: 'Домен ещё не подтверждён. Подтвердите его в окне расширения, чтобы заполнять формы на этом сайте.',
  unknown: 'Произошла непредвиденная ошибка. Попробуйте ещё раз.',
};

export function describeReason(code: ReasonCode): string {
  return REASON_TEXT[code];
}

export function describeUserError(code: UserErrorCode): string {
  return USER_ERROR_TEXT[code];
}
