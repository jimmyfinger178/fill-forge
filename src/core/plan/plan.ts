// Fill planning: converts classified fields into deterministic generation tasks.
// Pure, DOM-free, fully testable.
import type { DataType, FieldDescriptor } from '../../shared/fields';
import { generateValue, type CoreCatalog, type Profile } from '../catalog';
import { classifyField } from '../classify/classify';
import { getPersona, isPersonaProfile, type Persona } from '../persona';
import { fieldRng } from '../rng';

export interface PlannedField {
  descriptor: FieldDescriptor;
  /** Null when the field is not recognized; it will be reported as skipped. */
  dataType: DataType | null;
  /** Deterministic value; null for skipped or non-text controls. */
  generated: string | null;
  /** For checkbox fields: whether to check it. */
  checked: boolean | null;
  /** Reason code for recognized fields that the chosen profile cannot fill (e.g. SSN in RU). */
  skipReason?: 'profile_missing';
  /** Radio group type ('gender' | 'title') or a free deterministic choice. */
  choiceKind?: 'persona' | 'free';
  /** Persona salutation for persona-linked title radio groups. */
  titleFromPersona?: string;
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

export function planField(
  catalog: CoreCatalog,
  profile: Profile,
  seed: string,
  _index: number,
  descriptor: FieldDescriptor,
  options: { persona?: Persona | null; now?: number } = {},
): PlannedField {
  const dataType = classifyField(descriptor);
  if (dataType === null) {
    return { descriptor, dataType: null, generated: null, checked: null };
  }
  if (dataType === 'consent') {
    return { descriptor, dataType, generated: null, checked: profile.tickConsent ? true : null };
  }
  if (dataType === 'choice') {
    // Radio groups without persona semantics: the strategy picks a free option from the field stream.
    return { descriptor, dataType, generated: null, checked: null, choiceKind: 'free' };
  }
  if (descriptor.control === 'radio' && (dataType === 'gender' || dataType === 'title')) {
    const persona = options.persona !== undefined
      ? options.persona
      : isPersonaProfile(profile.id)
        ? getPersona(profile.id, seed, options.now)
        : null;
    if (persona) {
      // Persona-linked radio group: the preferred value comes from the single persona
      // (gender for both groups; salutation is the persona's own title).
      return { descriptor, dataType, generated: persona.gender, checked: null, choiceKind: 'persona', ...(dataType === 'title' ? { titleFromPersona: persona.title } : {}) };
    }
    // Edge-cases has no persona: a free deterministic option (e.g. arbitrary salutation or gender).
    return { descriptor, dataType, generated: null, checked: null, choiceKind: 'free' };
  }
  // A recognized type without a generator in this profile is skipped honestly.
  if (!profile.generators[dataType]) {
    return { descriptor, dataType, generated: null, checked: null, skipReason: 'profile_missing' };
  }
  const rng = fieldRng(seed, profile.id, descriptor.key);
  const persona = options.persona !== undefined
    ? options.persona
    : isPersonaProfile(profile.id)
      ? getPersona(profile.id, seed, options.now)
      : null;
  const value = generateValue(catalog, {
    profileId: profile.id,
    seed,
    type: dataType,
    gender: persona?.gender ?? (rng.bool(0.5) ? 'male' : 'female'),
    field: descriptor,
    rng,
    persona,
    ...(options.now !== undefined ? { now: options.now } : {}),
  });
  return { descriptor, dataType, generated: value, checked: null };
}

export function buildPlan(
  catalog: CoreCatalog,
  profileId: string,
  seed: string,
  descriptors: readonly FieldDescriptor[],
  options: { now?: number } = {},
): FillPlan {
  const profile = catalog.profiles.get(profileId);
  if (!profile) throw new Error(`Unknown profile "${profileId}"`);
  const now = options.now ?? Date.now();
  const persona = isPersonaProfile(profile.id) ? getPersona(profile.id, seed, now) : null;
  const planFieldByIndex = (descriptor: FieldDescriptor, index: number): PlannedField =>
    planField(catalog, profile, seed, index, descriptor, { persona, now });
  const fields = descriptors.map((descriptor, index) => {
    const withKey: FieldDescriptor = descriptor.key ? descriptor : { ...descriptor, key: buildFieldKey(index, descriptor) };
    return planFieldByIndex(withKey, index);
  });

  // "Повторите пароль" must match the password field: a form with two different
  // generated passwords would always fail its own validation. Repeat fields copy the
  // value of the first password field in the same plan (both valid profiles included).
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
