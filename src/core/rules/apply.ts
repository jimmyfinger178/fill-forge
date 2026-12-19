// Rule value resolution: fixed user value or a catalog generator run with the
// field's deterministic stream. Pure and DOM-free.
import type { FieldDescriptor } from '../../shared/fields';
import type { CoreCatalog } from '../catalog';
import { getPersona, isPersonaProfile, type Persona } from '../persona';
import { fieldRng } from '../rng';
import type { FieldRule } from './model';

export interface RuleResolveContext {
  profileId: string;
  seed: string;
  descriptor: FieldDescriptor;
  now?: number;
}

export type RuleValueResult =
  | { ok: true; value: string }
  | { ok: false; reason: 'unknown_generator' | 'generator_failed'; detail?: string };

/**
 * Picks the persona used by a rule generator: the generator prefix selects the locale
 * persona so a rule keeps working in any profile (including edge-cases without a persona).
 */
function personaForGenerator(generatorId: string, profileId: string, seed: string, now: number): Persona | null {
  const prefix = generatorId.split(':')[0];
  if (prefix === 'edge') return null;
  if (prefix === 'ru') return getPersona('ru-valid', seed, now);
  if (prefix === 'en') return getPersona('en-valid', seed, now);
  return getPersona(isPersonaProfile(profileId) ? profileId : 'ru-valid', seed, now);
}

/** Produces the value a rule would write. Never touches the page. */
export function resolveRuleValue(catalog: CoreCatalog, rule: FieldRule, ctx: RuleResolveContext): RuleValueResult {
  if (rule.mode === 'fixed') {
    const { value } = rule;
    return { ok: true, value: value ?? '' };
  }
  const generatorId = rule.generatorId;
  if (!generatorId) return { ok: false, reason: 'unknown_generator' };
  const generator = catalog.generators.get(generatorId);
  if (!generator) return { ok: false, reason: 'unknown_generator' };
  const now = ctx.now ?? Date.now();
  const persona = personaForGenerator(generatorId, ctx.profileId, ctx.seed, now);
  const rng = fieldRng(ctx.seed, ctx.profileId, `${ctx.descriptor.key}|rule|${generatorId}`);
  try {
    const value = generator.generate({
      field: ctx.descriptor,
      rng,
      gender: persona?.gender ?? (rng.bool(0.5) ? 'male' : 'female'),
      persona,
      now,
    });
    return { ok: true, value };
  } catch (error) {
    return {
      ok: false,
      reason: 'generator_failed',
      ...(error instanceof Error ? { detail: error.message } : {}),
    };
  }
}
