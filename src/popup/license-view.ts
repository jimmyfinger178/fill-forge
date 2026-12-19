// Pure view-model for the license section of the popup.
// All strings are in Russian and are rendered with textContent only.
import {
  TRIAL_DAYS,
  formatLicenseDate,
  formatTrialEnd,
  type AccessState,
  type LicenseEvaluation,
  type TrialStatus,
} from '../pro/license';
import type { StoredLicense } from '../shared/license';
import { compactText } from '../shared/text';

export type LicenseTone = 'ok' | 'free' | 'warn' | 'error';

export interface LicenseView {
  tone: LicenseTone;
  /** Main status: «Бесплатная версия», «Pro активен», «Срок лицензии истёк», … */
  title: string;
  detail: string;
  /** Trial line shown alongside an activated key, or null. */
  trialLine: string | null;
  /** Whether the «Попробовать Pro — 14 дней» button is offered. */
  canStartTrial: boolean;
  /** Whether a key is stored and can be removed from this device. */
  hasStoredKey: boolean;
  /** Whether Pro features are currently available (license, demo key or trial). */
  pro: boolean;
}

function plural(n: number, one: string, few: string, many: string): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

function editionTitle(edition: string): string {
  if (edition === 'team') return 'Team';
  if (edition === 'demo') return 'DEMO';
  return 'Pro';
}

function trialLineFor(trial: TrialStatus): string | null {
  if (!trial.started || trial.startedAt === null) return null;
  if (trial.active) {
    return `Пробный период Pro: осталось ${trial.daysLeft} ${plural(trial.daysLeft, 'день', 'дня', 'дней')} (до ${formatTrialEnd(trial.startedAt)}).`;
  }
  return `Пробный период закончился ${formatTrialEnd(trial.startedAt)}.`;
}

export function deriveLicenseView(
  stored: StoredLicense | null,
  evaluation: LicenseEvaluation | null,
  trial: TrialStatus,
  access: AccessState,
): LicenseView {
  const base = { pro: access.pro, canStartTrial: false, hasStoredKey: stored !== null };

  if (!evaluation) {
    if (trial.active && trial.startedAt !== null) {
      return {
        ...base,
        tone: 'ok',
        title: 'Пробный период Pro',
        detail: `Осталось ${trial.daysLeft} ${plural(trial.daysLeft, 'день', 'дня', 'дней')} (до ${formatTrialEnd(trial.startedAt)}).`,
        trialLine: null,
        canStartTrial: false,
      };
    }
    if (trial.expired && trial.startedAt !== null) {
      return {
        ...base,
        tone: 'free',
        title: 'Бесплатная версия',
        detail: `Пробный период закончился ${formatTrialEnd(trial.startedAt)}. Pro можно активировать ключом.`,
        trialLine: null,
        canStartTrial: false,
      };
    }
    return {
      ...base,
      tone: 'free',
      title: 'Бесплатная версия',
      detail: `Pro-функции не активны. Попробуйте Pro бесплатно ${TRIAL_DAYS} дней или активируйте ключ.`,
      trialLine: null,
      canStartTrial: true,
    };
  }

  const trialLine = trialLineFor(trial);
  const canTrial = !trial.started;

  if (evaluation.status === 'valid') {
    const { payload, daysLeft } = evaluation;
    const name = compactText(payload.name, 120);
    const seats = `${payload.seats} ${plural(payload.seats, 'место', 'места', 'мест')}`;
    return {
      ...base,
      tone: 'ok',
      title: `Pro активен · ${editionTitle(evaluation.edition)}`,
      detail: `Действует до ${formatLicenseDate(payload.exp)} (осталось ${daysLeft} ${plural(daysLeft, 'день', 'дня', 'дней')}) · ${seats}${name ? ` · ${name}` : ''}.`,
      trialLine,
      canStartTrial: canTrial,
    };
  }

  if (evaluation.status === 'demo') {
    const { payload, daysLeft } = evaluation;
    return {
      ...base,
      tone: 'ok',
      title: 'DEMO-лицензия',
      detail: `Демо-доступ Pro до ${formatLicenseDate(payload.exp)} (осталось ${daysLeft} ${plural(daysLeft, 'день', 'дня', 'дней')}). Демо-лицензия бесплатна и предназначена для знакомства с Pro.`,
      trialLine,
      canStartTrial: canTrial,
    };
  }

  if (evaluation.status === 'expired') {
    return {
      ...base,
      tone: 'warn',
      title: 'Срок лицензии истёк',
      detail: `Лицензия ${editionTitle(evaluation.edition)} действовала до ${formatLicenseDate(evaluation.expiredAt)}. Продлите лицензию или активируйте новый ключ.`,
      trialLine,
      canStartTrial: canTrial,
    };
  }

  if (evaluation.status === 'unsupported') {
    return {
      ...base,
      tone: 'error',
      title: 'Не удалось проверить ключ',
      detail: evaluation.reason,
      trialLine,
      canStartTrial: canTrial,
    };
  }

  return {
    ...base,
    tone: 'error',
    title: 'Лицензия недействительна',
    detail: evaluation.reason,
    trialLine,
    canStartTrial: canTrial,
  };
}
