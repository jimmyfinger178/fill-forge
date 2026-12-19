// Fill planning: converts classified fields into deterministic generation tasks.
// Pure, DOM-free, fully testable.
import type { DataType, FieldDescriptor } from '../../shared/fields';
import { generateValue, type CoreCatalog, type Profile } from '../catalog';
import { classifyField } from '../classify/classify';
import { fieldRng, type Rng } from '../rng';

export interface PlannedField {
  descriptor: FieldDescriptor;
  /** Null when the field is not recognized; it will be reported as skipped. */
  dataType: DataType | null;
  /** Deterministic value; null for skipped or non-text controls. */
  generated: string | null;
  /** For checkbox fields: whether to check it. */
  checked: boolean | null;
}

export interface FillPlan {
  profileId: string;
  seed: string;
  fields: PlannedField[];
}

export function buildFieldKey(index: number, descriptor: FieldDescriptor): string {
  const base = descriptor.name || descriptor.id || descriptor.autocomplete || descriptor.label || 'field';
  const clean = base.toLowerCase().replace(/[^a-zа-яё0-9]+/gi, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'field';
  return `${index}:${clean}`;
}

function chooseGender(rng: Rng): 'male' | 'female' {
  return rng.bool(0.5) ? 'male' : 'female';
}

export function planField(
  catalog: CoreCatalog,
  profile: Profile,
  seed: string,
  _index: number,
  descriptor: FieldDescriptor,
): PlannedField {
  const dataType = classifyField(descriptor);
  if (dataType === null) {
    return { descriptor, dataType: null, generated: null, checked: null };
  }
  if (dataType === 'consent') {
    return { descriptor, dataType, generated: null, checked: profile.tickConsent ? true : null };
  }
  const rng = fieldRng(seed, profile.id, descriptor.key);
  const gender = chooseGender(fieldRng(seed, profile.id, `${descriptor.key}:gender`));
  const value = generateValue(catalog, {
    profileId: profile.id,
    seed,
    type: dataType,
    gender,
    field: descriptor,
    rng,
  });
  return { descriptor, dataType, generated: value, checked: null };
}

export function buildPlan(
  catalog: CoreCatalog,
  profileId: string,
  seed: string,
  descriptors: readonly FieldDescriptor[],
): FillPlan {
  const profile = catalog.profiles.get(profileId);
  if (!profile) throw new Error(`Unknown profile "${profileId}"`);
  const planFieldByIndex = (descriptor: FieldDescriptor, index: number): PlannedField =>
    planField(catalog, profile, seed, index, descriptor);
  const fields = descriptors.map((descriptor, index) => {
    const withKey: FieldDescriptor = descriptor.key ? descriptor : { ...descriptor, key: buildFieldKey(index, descriptor) };
    return planFieldByIndex(withKey, index);
  });

  // "Повторите пароль" must match the password field: a form with two different
  // generated passwords would always fail its own validation. Repeat fields copy the
  // value of the first password field in the same plan (both profiles included).
  let firstPassword: string | null = null;
  for (const planned of fields) {
    if (planned.dataType !== 'password' || planned.generated === null) continue;
    if (firstPassword === null) {
      firstPassword = planned.generated;
    } else if (isPasswordRepeat(planned.descriptor)) {
      planned.generated = firstPassword;
    }
  }
  return { profileId, seed, fields };
}

const PASSWORD_REPEAT_RE = /(repeat|retype|again|confirm|повтор|подтвержд|ещ[её]\s+раз|снова)/i;

/** True when structural hints of the field say it asks to repeat a password. */
export function isPasswordRepeat(descriptor: FieldDescriptor): boolean {
  const hints = `${descriptor.name} ${descriptor.id} ${descriptor.label} ${descriptor.placeholder} ${descriptor.autocomplete}`;
  return PASSWORD_REPEAT_RE.test(hints);
}
