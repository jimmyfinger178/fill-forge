// Built-in generator catalog and profiles. New generators/profiles are added by
// registering them here or in an extension module; the engine does not change.
import type { DataType, FieldDescriptor } from '../shared/fields';
import type { Rng } from './rng';
import { Registry } from './registry';
import { EDGE_GENERATORS, createEdgeGenerator, EDGE_TYPES } from './generators/edge';
import { RU_GENERATORS } from './generators/ru';
import { EN_GENERATORS } from './generators/en';
import type { GeneratorContext, ValueGenerator } from './generators/types';
import type { Persona } from './persona';

export interface Profile {
  id: string;
  title: string;
  description: string;
  /** Data type -> generator id (in the generator registry). */
  generators: Readonly<Partial<Record<DataType, string>>>;
  /** Whether unchecked consent checkboxes should be ticked. */
  tickConsent: boolean;
}

/** Data types that have a realistic generator in at least one valid profile. */
export const VALID_TYPES: readonly DataType[] = [
  'firstName', 'lastName', 'middleName', 'fullName', 'email', 'password', 'phone', 'birthDate',
  'city', 'address', 'postalCode', 'login', 'organization', 'inn', 'snils', 'ogrn', 'ogrnip',
  'kpp', 'bik', 'passport', 'url', 'number', 'date', 'time', 'month', 'range', 'color', 'text', 'textarea',
  'title', 'middleInitial', 'gender', 'age', 'birthDay', 'birthMonth', 'birthYear', 'jobTitle', 'income',
  'addressLine1', 'addressLine2', 'addressLine3', 'addressLevel1', 'addressLevel3', 'country', 'countryName',
  'telCountryCode', 'telNational', 'telAreaCode', 'telLocal', 'telLocalPrefix', 'telLocalSuffix',
  'ccType', 'ccName', 'ccGivenName', 'ccAdditionalName', 'ccFamilyName', 'ccNumber', 'ccExp', 'ccExpMonth',
  'ccExpYear', 'ccCsc', 'ccIssuer', 'ccSupportPhone',
  'carMake', 'carModel', 'carYear', 'vin', 'licensePlate', 'engineNumber', 'vehicleRegistration',
  'vehicleTitle', 'insurancePolicy', 'insuranceCompany', 'insuranceValidUntil', 'nextMaintenanceDate',
  'driverLicense', 'ssn', 'iban', 'swift', 'bankAccount', 'usRouting', 'nationalInsurance',
];

type ValidType = Exclude<DataType, 'consent'>;

/** Russian profile: all types except SSN and US routing (no such data in the RU persona). */
const RU_GENERATOR_BY_TYPE: Partial<Record<ValidType, string>> = {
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
  time: 'common:time',
  month: 'common:month',
  range: 'common:range',
  color: 'common:color',
  text: 'common:text',
  textarea: 'common:textarea',
  title: 'ru:title',
  middleInitial: 'ru:middleInitial',
  gender: 'ru:gender',
  age: 'ru:age',
  birthDay: 'ru:birthDay',
  birthMonth: 'ru:birthMonth',
  birthYear: 'ru:birthYear',
  jobTitle: 'ru:jobTitle',
  income: 'ru:income',
  addressLine1: 'ru:addressLine1',
  addressLine2: 'ru:addressLine2',
  addressLine3: 'ru:addressLine3',
  addressLevel1: 'ru:addressLevel1',
  addressLevel3: 'ru:addressLevel3',
  country: 'ru:country',
  countryName: 'ru:countryName',
  telCountryCode: 'ru:telCountryCode',
  telNational: 'ru:telNational',
  telAreaCode: 'ru:telAreaCode',
  telLocal: 'ru:telLocal',
  telLocalPrefix: 'ru:telLocalPrefix',
  telLocalSuffix: 'ru:telLocalSuffix',
  ccType: 'ru:ccType',
  ccName: 'ru:ccName',
  ccGivenName: 'ru:ccGivenName',
  ccAdditionalName: 'ru:ccAdditionalName',
  ccFamilyName: 'ru:ccFamilyName',
  ccNumber: 'ru:ccNumber',
  ccExp: 'ru:ccExp',
  ccExpMonth: 'ru:ccExpMonth',
  ccExpYear: 'ru:ccExpYear',
  ccCsc: 'ru:ccCsc',
  ccIssuer: 'ru:ccIssuer',
  ccSupportPhone: 'ru:ccSupportPhone',
  carMake: 'ru:carMake',
  carModel: 'ru:carModel',
  carYear: 'ru:carYear',
  vin: 'ru:vin',
  licensePlate: 'ru:licensePlate',
  engineNumber: 'ru:engineNumber',
  vehicleRegistration: 'ru:vehicleRegistration',
  vehicleTitle: 'ru:vehicleTitle',
  insurancePolicy: 'ru:insurancePolicy',
  insuranceCompany: 'ru:insuranceCompany',
  insuranceValidUntil: 'ru:insuranceValidUntil',
  nextMaintenanceDate: 'ru:nextMaintenanceDate',
  driverLicense: 'ru:driverLicense',
  iban: 'ru:iban',
  swift: 'ru:swift',
  bankAccount: 'ru:bankAccount',
  nationalInsurance: 'ru:nationalInsurance',
};

/** English (en-US) profile: no Russian tax/registration identifiers (honest profile_missing). */
const EN_GENERATOR_BY_TYPE: Partial<Record<ValidType, string>> = {
  firstName: 'en:firstName',
  lastName: 'en:lastName',
  middleName: 'en:middleName',
  fullName: 'en:fullName',
  email: 'en:email',
  password: 'en:password',
  phone: 'en:phone',
  birthDate: 'en:birthDate',
  city: 'en:city',
  address: 'en:address',
  postalCode: 'en:postalCode',
  login: 'en:login',
  organization: 'en:organization',
  passport: 'en:passport',
  url: 'en:url',
  number: 'common:number',
  date: 'en:date',
  time: 'common:time',
  month: 'common:month',
  range: 'common:range',
  color: 'common:color',
  text: 'en:text',
  textarea: 'common:textarea',
  title: 'en:title',
  middleInitial: 'en:middleInitial',
  gender: 'en:gender',
  age: 'en:age',
  birthDay: 'en:birthDay',
  birthMonth: 'en:birthMonth',
  birthYear: 'en:birthYear',
  jobTitle: 'en:jobTitle',
  income: 'en:income',
  addressLine1: 'en:addressLine1',
  addressLine2: 'en:addressLine2',
  addressLine3: 'en:addressLine3',
  addressLevel1: 'en:addressLevel1',
  addressLevel3: 'en:addressLevel3',
  country: 'en:country',
  countryName: 'en:countryName',
  telCountryCode: 'en:telCountryCode',
  telNational: 'en:telNational',
  telAreaCode: 'en:telAreaCode',
  telLocal: 'en:telLocal',
  telLocalPrefix: 'en:telLocalPrefix',
  telLocalSuffix: 'en:telLocalSuffix',
  ccType: 'en:ccType',
  ccName: 'en:ccName',
  ccGivenName: 'en:ccGivenName',
  ccAdditionalName: 'en:ccAdditionalName',
  ccFamilyName: 'en:ccFamilyName',
  ccNumber: 'en:ccNumber',
  ccExp: 'en:ccExp',
  ccExpMonth: 'en:ccExpMonth',
  ccExpYear: 'en:ccExpYear',
  ccCsc: 'en:ccCsc',
  ccIssuer: 'en:ccIssuer',
  ccSupportPhone: 'en:ccSupportPhone',
  carMake: 'en:carMake',
  carModel: 'en:carModel',
  carYear: 'en:carYear',
  vin: 'en:vin',
  licensePlate: 'en:licensePlate',
  engineNumber: 'en:engineNumber',
  vehicleRegistration: 'en:vehicleRegistration',
  vehicleTitle: 'en:vehicleTitle',
  insurancePolicy: 'en:insurancePolicy',
  insuranceCompany: 'en:insuranceCompany',
  insuranceValidUntil: 'en:insuranceValidUntil',
  nextMaintenanceDate: 'en:nextMaintenanceDate',
  driverLicense: 'en:driverLicense',
  ssn: 'en:ssn',
  iban: 'en:iban',
  swift: 'en:swift',
  bankAccount: 'en:bankAccount',
  usRouting: 'en:usRouting',
  nationalInsurance: 'en:nationalInsurance',
};

function buildGenerators(): Registry<ValueGenerator> {
  const registry = new Registry<ValueGenerator>();
  for (const generator of RU_GENERATORS) registry.register(generator);
  for (const generator of EN_GENERATORS) registry.register(generator);
  for (const generator of EDGE_GENERATORS) registry.register(generator);
  return registry;
}

function buildProfiles(generators: Registry<ValueGenerator>): Registry<Profile> {
  const registry = new Registry<Profile>();

  const ruValid: Profile = {
    id: 'ru-valid',
    title: 'Валидный пользователь RU',
    description: 'Единая персона: ФИО, телефон +7, адрес, карта (Visa/MasterCard), автомобиль, ИНН/СНИЛС/ОГРН с верными контрольными суммами.',
    generators: RU_GENERATOR_BY_TYPE,
    tickConsent: true,
  };
  registry.register(ruValid);

  const enValid: Profile = {
    id: 'en-valid',
    title: 'Валидный пользователь EN',
    description: 'Единая персона en-US: английские имя и адрес (штат, ZIP), телефон +1 (415) 555-01xx, SSN, карта, автомобиль США.',
    generators: EN_GENERATOR_BY_TYPE,
    tickConsent: true,
  };
  registry.register(enValid);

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
    if (type === 'consent' || type === 'choice') continue;
    if (!generators.has(`edge:${type}`)) generators.register(createEdgeGenerator(type));
  }
  const profiles = buildProfiles(generators);
  return { generators, profiles };
}

export const DEFAULT_PROFILE_ID = 'ru-valid';
export const EN_PROFILE_ID = 'en-valid';
export const EDGE_PROFILE_ID = 'edge-cases';
export const DEFAULT_SEED = 'dummydeck';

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
  /** Single persona for the valid profiles (optional for edge-cases). */
  persona?: Persona | null;
  /** Reference timestamp for age and future dates. */
  now?: number;
}

/** Resolves the generator for a data type in a profile and runs it. */
export function generateValue(catalog: CoreCatalog, request: GenerationRequest): string | null {
  const profile = catalog.profiles.get(request.profileId);
  if (!profile) return null;
  const generatorId = profile.generators[request.type];
  if (!generatorId) return null;
  const generator = catalog.generators.get(generatorId);
  if (!generator) return null;
  const ctx: GeneratorContext = {
    field: request.field,
    rng: request.rng,
    gender: request.gender,
    persona: request.persona ?? null,
    now: request.now ?? Date.now(),
  };
  return generator.generate(ctx);
}
