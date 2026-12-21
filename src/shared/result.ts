// Result taxonomy shared by the content engine, popup and reports.

export type FillStatus = 'filled' | 'skipped' | 'unknown';

export type ReasonCode =
  /** Поле успешно заполнено. */
  | 'ok'
  /** Не удалось распознать тип данных поля. */
  | 'unclassified'
  /** Тип элемента формы не поддерживается. */
  | 'unsupported_control'
  /** Загрузка файлов не поддерживается. */
  | 'file_input'
  /** Элемент относится к CAPTCHA и не трогается. */
  | 'captcha'
  /** Поле скрыто от пользователя. */
  | 'hidden'
  /** Поле отключено (disabled). */
  | 'disabled'
  /** Поле доступно только для чтения. */
  | 'readonly'
  /** Кнопка или элемент отправки формы, а не поле. */
  | 'submit_control'
  /** В списке нет доступных вариантов. */
  | 'no_options'
  /** Тип поля распознан, но в выбранном профиле нет данных для него. */
  | 'profile_missing'
  /** Закрытый Shadow DOM не поддерживается. */
  | 'closed_shadow'
  /** Кросс-доменный iframe не поддерживается. */
  | 'cross_origin_iframe'
  /** Виртуализированный виджет не поддерживается. */
  | 'virtualized_widget'
  /** Не удалось записать значение (ошибка до записи). */
  | 'write_failed'
  /** Значение записано, но событие не отработало: итог неизвестен. */
  | 'write_unverified'
  /** Виджет не открылся после клика. */
  | 'widget_not_opened'
  /** Виджет не ответил за отведённое время. */
  | 'widget_timeout'
  /** В списке нет подходящего варианта для этого поля (вариант не выбран). */
  | 'option_not_found'
  /** Общий лимит времени заполнения исчерпан. */
  | 'deadline_exceeded'
  /** Фрейм или его документ недоступны. */
  | 'unreachable_frame'
  /** Домен не подтверждён пользователем. */
  | 'domain_not_confirmed'
  /** Непредвиденная ошибка при обработке поля. */
  | 'unknown_error'
  /** Правило поля ссылается на недоступный генератор или некорректно. */
  | 'rule_invalid';

export type UserErrorCode =
  | 'no_active_tab'
  | 'restricted_page'
  | 'injection_failed'
  | 'content_unreachable'
  | 'storage_read_failed'
  | 'storage_write_failed'
  | 'invalid_profile'
  | 'invalid_seed'
  | 'domain_not_confirmed'
  | 'unknown';

export interface FieldReport {
  fieldKey: string;
  /** Human-readable hint taken from the page (label / aria-label / name), truncated. */
  label: string;
  dataType: string | null;
  status: FillStatus;
  reason: ReasonCode;
  detail?: string;
  frame: 'top' | 'iframe';
  /** Set to 'rule' when the value was produced by a user rule (never contains the value). */
  source?: 'rule';
}

export interface FillCounts {
  filled: number;
  skipped: number;
  unknown: number;
}

export interface FillReport {
  version: number;
  /** Hostname only: no paths, no query strings, no page content. */
  hostname: string;
  profileId: string;
  profileTitle: string;
  seed: string;
  startedAt: number;
  durationMs: number;
  counts: FillCounts;
  fields: FieldReport[];
  indicatorShown: boolean;
  /** Present and true for a dry-run ("Проверить страницу") report: nothing was written. */
  dryRun?: boolean;
}

export function countStatuses(fields: readonly Pick<FieldReport, 'status'>[]): FillCounts {
  const counts: FillCounts = { filled: 0, skipped: 0, unknown: 0 };
  for (const field of fields) counts[field.status] += 1;
  return counts;
}
