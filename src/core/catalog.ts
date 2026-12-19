// Built-in generator catalog and profiles. New generators/profiles are added by
// registering them here or in an extension module; the engine does not change.
import type { DataType, FieldDescriptor } from '../shared/fields';
import type { Rng } from './rng';
import { Registry } from './registry';
import { EDGE_GENERATORS, createEdgeGenerator, EDGE_TYPES } from './generators/edge';
import { RU_GENERATORS } from './generators/ru';
import type { ValueGenerator } from './generators/types';

export interface Profile {
  id: string;
  title: string;
  description: string;
  /** Data type -> generator id (in the generator registry). */
  generators: Readonly<Partial<Record<DataType, string>>>;
  /** Whether unchecked consent checkboxes should be ticked. */
  tickConsent: boolean;
}

/** Data types that have a realistic generator. */
export const VALID_TYPES: readonly DataType[] = [
  'firstName', 'lastName', 'middleName', 'fullName', 'email', 'password', 'phone', 'birthDate',
  'city', 'address', 'postalCode', 'login', 'organization', 'inn', 'snils', 'ogrn', 'ogrnip',
  'kpp', 'bik', 'passport', 'url', 'number', 'date', 'text', 'textarea',
];

const VALID_GENERATOR_BY_TYPE: Partial<Record<Exclude<DataType, 'consent'>, string>> = {
  firstName: 'ru:firstName',
  lastName: 'ru:lastName',
  middleName: 'ru:middleName',
  fullName: 'ru:fullName',
  email: 'ru:email',
  password: 'ru:password',
  phone: 'ru:phone',
  birthDate: 'ru:birthDate',
  city: 'ru:city',
  address: 'ru:address',
  postalCode: 'ru:postalCode',
  login: 'ru:login',
  organization: 'ru:organization',
  inn: 'ru:inn',
  snils: 'ru:snils',
  ogrn: 'ru:ogrn',
  ogrnip: 'ru:ogrnip',
  kpp: 'ru:kpp',
  bik: 'ru:bik',
  passport: 'ru:passport',
  url: 'common:url',
  number: 'common:number',
  date: 'ru:date',
  text: 'common:text',
  textarea: 'common:textarea',
};

function buildGenerators(): Registry<ValueGenerator> {
  const registry = new Registry<ValueGenerator>();
  for (const generator of RU_GENERATORS) registry.register(generator);
  for (const generator of EDGE_GENERATORS) registry.register(generator);
  return registry;
}

function buildProfiles(generators: Registry<ValueGenerator>): Registry<Profile> {
  const registry = new Registry<Profile>();

  const ruValid: Profile = {
    id: 'ru-valid',
    title: 'Валидный пользователь RU',
    description: 'Реалистичные данные: ФИО, телефон +7, ИНН/СНИЛС/ОГРН с верными контрольными суммами, даты и адреса.',
    generators: Object.fromEntries(
      VALID_TYPES.map((type) => [type, VALID_GENERATOR_BY_TYPE[type as Exclude<DataType, 'consent'>]]),
    ),
    tickConsent: true,
  };
  registry.register(ruValid);

  const edgeGenerators: Partial<Record<DataType, string>> = {};
  for (const type of EDGE_TYPES) edgeGenerators[type] = `edge:${type}`;
  const edgeCases: Profile = {
    id: 'edge-cases',
    title: 'Edge-cases',
    description: 'Пограничные и мусорные значения: XSS-строки, 5000 символов, битые контрольные суммы, високосные и несуществующие даты.',
    generators: edgeGenerators,
    tickConsent: true,
  };
  registry.register(edgeCases);

  // All profiles must reference registered generators.
  for (const profile of registry.list()) {
    for (const generatorId of Object.values(profile.generators)) {
      if (generatorId && !generators.has(generatorId)) {
        throw new Error(`Profile "${profile.id}" references unknown generator "${generatorId}"`);
      }
    }
  }
  return registry;
}

export interface CoreCatalog {
  generators: Registry<ValueGenerator>;
  profiles: Registry<Profile>;
}

export function createCatalog(): CoreCatalog {
  const generators = buildGenerators();
  // Register edge generators for types that are added later without an explicit builder.
  for (const type of VALID_TYPES) {
    if (type === 'consent') continue;
    if (!generators.has(`edge:${type}`)) generators.register(createEdgeGenerator(type));
  }
  const profiles = buildProfiles(generators);
  return { generators, profiles };
}

export const DEFAULT_PROFILE_ID = 'ru-valid';
export const EDGE_PROFILE_ID = 'edge-cases';
export const DEFAULT_SEED = 'fillforge';

const SEED_RE = /^[A-Za-z0-9_-]{1,64}$/;

export function isValidSeed(seed: string): boolean {
  return SEED_RE.test(seed);
}

export interface GenerationRequest {
  profileId: string;
  seed: string;
  type: DataType;
  gender: 'male' | 'female';
  field: FieldDescriptor;
  rng: Rng;
}

/** Resolves the generator for a data type in a profile and runs it. */
export function generateValue(catalog: CoreCatalog, request: GenerationRequest): string | null {
  const profile = catalog.profiles.get(request.profileId);
  if (!profile) return null;
  const generatorId = profile.generators[request.type];
  if (!generatorId) return null;
  const generator = catalog.generators.get(generatorId);
  if (!generator) return null;
  return generator.generate({ field: request.field, rng: request.rng, gender: request.gender });
}
