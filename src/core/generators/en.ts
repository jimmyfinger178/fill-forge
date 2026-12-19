// US-English (en-US) generators on the same single-persona model.
// Values are English-only: no Cyrillic, US names, streets, states, ZIP, phones and dates.
import { TEXT_PHRASES_EN } from '../data/dict.en';
import { generatePassword } from './ru';
import {
  addMonths,
  fitMaxLength,
  formatCardNumber,
  formatDate,
  type GeneratorContext,
  type ValueGenerator,
} from './types';
import type { Persona } from '../persona';

function requirePersona(ctx: GeneratorContext): Persona {
  if (!ctx.persona) throw new Error('Persona generator used without a persona');
  return ctx.persona;
}

function fit(value: string): (ctx: GeneratorContext) => string {
  return (ctx) => fitMaxLength(value, ctx.field);
}

export const EN_GENERATORS: readonly ValueGenerator[] = [
  // ---- Personal details ----
  {
    id: 'en:firstName',
    title: 'First name (EN)',
    generate: (ctx) => fit(requirePersona(ctx).firstName)(ctx),
  },
  {
    id: 'en:lastName',
    title: 'Last name (EN)',
    generate: (ctx) => fit(requirePersona(ctx).lastName)(ctx),
  },
  {
    id: 'en:middleName',
    title: 'Middle name (EN)',
    generate: (ctx) => fit(requirePersona(ctx).middleName)(ctx),
  },
  {
    id: 'en:fullName',
    title: 'Full name (EN)',
    generate: (ctx) => fit(requirePersona(ctx).fullName)(ctx),
  },
  {
    id: 'en:email',
    title: 'Email (EN)',
    generate: (ctx) => fit(requirePersona(ctx).email)(ctx),
  },
  {
    id: 'en:password',
    title: 'Password',
    generate: (ctx) => generatePassword(ctx.rng, ctx.field.maxLength),
  },
  {
    id: 'en:phone',
    title: 'Phone (EN)',
    generate: (ctx) => fit(requirePersona(ctx).phone.phone)(ctx),
  },
  {
    id: 'en:birthDate',
    title: 'Birth date (EN)',
    generate: (ctx) => {
      const p = requirePersona(ctx);
      return formatDate(p.birthDay, p.birthMonth, p.birthYear, ctx.field, 'en-US');
    },
  },
  {
    id: 'en:date',
    title: 'Date (EN)',
    generate: (ctx) => {
      const date = addMonths(ctx.now + 86_400_000, ctx.rng.int(0, 11));
      return formatDate(date.day, date.month, date.year, ctx.field, 'en-US');
    },
  },
  {
    id: 'en:city',
    title: 'City (EN)',
    generate: (ctx) => fit(requirePersona(ctx).city)(ctx),
  },
  {
    id: 'en:address',
    title: 'Address (EN)',
    generate: (ctx) => fit(requirePersona(ctx).addressFull)(ctx),
  },
  {
    id: 'en:postalCode',
    title: 'ZIP code',
    generate: (ctx) => fit(requirePersona(ctx).postalCode)(ctx),
  },
  {
    id: 'en:login',
    title: 'Login (EN)',
    generate: (ctx) => fit(requirePersona(ctx).login)(ctx),
  },
  {
    id: 'en:organization',
    title: 'Organization (EN)',
    generate: (ctx) => fit(requirePersona(ctx).organization)(ctx),
  },
  {
    id: 'en:passport',
    title: 'Passport (US)',
    generate: (ctx) => fit(requirePersona(ctx).passport)(ctx),
  },
  // ---- Personal details ----
  {
    id: 'en:title',
    title: 'Title (EN)',
    generate: (ctx) => fit(requirePersona(ctx).title)(ctx),
  },
  {
    id: 'en:middleInitial',
    title: 'Middle initial (EN)',
    generate: (ctx) => fit(requirePersona(ctx).middleInitial)(ctx),
  },
  {
    id: 'en:gender',
    title: 'Gender (EN)',
    generate: (ctx) => (requirePersona(ctx).gender === 'male' ? 'Male' : 'Female'),
  },
  {
    id: 'en:age',
    title: 'Age',
    generate: (ctx) => String(requirePersona(ctx).age(ctx.now)),
  },
  {
    id: 'en:birthDay',
    title: 'Birth day',
    generate: (ctx) => String(requirePersona(ctx).birthDay).padStart(2, '0'),
  },
  {
    id: 'en:birthMonth',
    title: 'Birth month',
    generate: (ctx) => String(requirePersona(ctx).birthMonth).padStart(2, '0'),
  },
  {
    id: 'en:birthYear',
    title: 'Birth year',
    generate: (ctx) => String(requirePersona(ctx).birthYear),
  },
  {
    id: 'en:jobTitle',
    title: 'Job title (EN)',
    generate: (ctx) => fit(requirePersona(ctx).jobTitle)(ctx),
  },
  {
    id: 'en:income',
    title: 'Income (EN)',
    generate: (ctx) => String(requirePersona(ctx).income),
  },
  // ---- Address parts ----
  {
    id: 'en:addressLine1',
    title: 'Address line 1 (EN)',
    generate: (ctx) => fit(requirePersona(ctx).addressLine1)(ctx),
  },
  {
    id: 'en:addressLine2',
    title: 'Address line 2 (EN)',
    generate: (ctx) => fit(requirePersona(ctx).addressLine2)(ctx),
  },
  {
    id: 'en:addressLine3',
    title: 'Address line 3 (EN)',
    generate: (ctx) => fit(requirePersona(ctx).addressLine3)(ctx),
  },
  {
    id: 'en:addressLevel1',
    title: 'State (EN)',
    generate: (ctx) => {
      const p = requirePersona(ctx);
      // Two-letter state code when the field only accepts 2 characters (e.g. maxlength=2).
      if (ctx.field.maxLength === 2) return fitMaxLength(p.regionCode || p.region, ctx.field);
      return fit(p.region)(ctx);
    },
  },
  {
    id: 'en:addressLevel3',
    title: 'County (EN)',
    generate: (ctx) => fit(requirePersona(ctx).district || 'County')(ctx),
  },
  {
    id: 'en:country',
    title: 'Country code (EN)',
    generate: (ctx) => fit(requirePersona(ctx).country)(ctx),
  },
  {
    id: 'en:countryName',
    title: 'Country (EN)',
    generate: (ctx) => fit(requirePersona(ctx).countryName)(ctx),
  },
  // ---- Phone parts ----
  {
    id: 'en:telCountryCode',
    title: 'Phone country code (EN)',
    generate: (ctx) => fit(requirePersona(ctx).phone.countryCode)(ctx),
  },
  {
    id: 'en:telNational',
    title: 'National number (EN)',
    generate: (ctx) => fit(requirePersona(ctx).phone.national)(ctx),
  },
  {
    id: 'en:telAreaCode',
    title: 'Area code (EN)',
    generate: (ctx) => fit(requirePersona(ctx).phone.areaCode)(ctx),
  },
  {
    id: 'en:telLocal',
    title: 'Local number (EN)',
    generate: (ctx) => fit(requirePersona(ctx).phone.local)(ctx),
  },
  {
    id: 'en:telLocalPrefix',
    title: 'Local prefix (EN)',
    generate: (ctx) => fit(requirePersona(ctx).phone.localPrefix)(ctx),
  },
  {
    id: 'en:telLocalSuffix',
    title: 'Local suffix (EN)',
    generate: (ctx) => fit(requirePersona(ctx).phone.localSuffix)(ctx),
  },
  // ---- Payment card ----
  {
    id: 'en:ccType',
    title: 'Card type',
    generate: (ctx) => requirePersona(ctx).card.brand,
  },
  {
    id: 'en:ccName',
    title: 'Name on card',
    generate: (ctx) => fit(requirePersona(ctx).ccName)(ctx),
  },
  {
    id: 'en:ccGivenName',
    title: 'Card given name',
    generate: (ctx) => fit(requirePersona(ctx).ccGivenName)(ctx),
  },
  {
    id: 'en:ccAdditionalName',
    title: 'Card middle name',
    generate: (ctx) => fit(requirePersona(ctx).ccAdditionalName)(ctx),
  },
  {
    id: 'en:ccFamilyName',
    title: 'Card family name',
    generate: (ctx) => fit(requirePersona(ctx).ccFamilyName)(ctx),
  },
  {
    id: 'en:ccNumber',
    title: 'Card number',
    generate: (ctx) => fit(formatCardNumber(requirePersona(ctx).card.number, ctx.field))(ctx),
  },
  {
    id: 'en:ccExp',
    title: 'Card expiry',
    generate: (ctx) => fit(requirePersona(ctx).card.exp)(ctx),
  },
  {
    id: 'en:ccExpMonth',
    title: 'Card expiry month',
    generate: (ctx) => requirePersona(ctx).card.expMonthText,
  },
  {
    id: 'en:ccExpYear',
    title: 'Card expiry year',
    generate: (ctx) => fit(requirePersona(ctx).card.expYearText)(ctx),
  },
  {
    id: 'en:ccCsc',
    title: 'Card security code',
    generate: (ctx) => fit(requirePersona(ctx).card.cvc)(ctx),
  },
  {
    id: 'en:ccIssuer',
    title: 'Card issuer',
    generate: (ctx) => fit(requirePersona(ctx).card.issuer)(ctx),
  },
  {
    id: 'en:ccSupportPhone',
    title: 'Card support phone',
    generate: (ctx) => fit(requirePersona(ctx).card.supportPhone)(ctx),
  },
  // ---- Vehicle ----
  {
    id: 'en:carMake',
    title: 'Car make',
    generate: (ctx) => fit(requirePersona(ctx).vehicle.make)(ctx),
  },
  {
    id: 'en:carModel',
    title: 'Car model',
    generate: (ctx) => fit(requirePersona(ctx).vehicle.model)(ctx),
  },
  {
    id: 'en:carYear',
    title: 'Car year',
    generate: (ctx) => String(requirePersona(ctx).vehicle.year),
  },
  {
    id: 'en:vin',
    title: 'VIN (US)',
    generate: (ctx) => fit(requirePersona(ctx).vehicle.vin)(ctx),
  },
  {
    id: 'en:licensePlate',
    title: 'License plate (US)',
    generate: (ctx) => fit(requirePersona(ctx).vehicle.licensePlate)(ctx),
  },
  {
    id: 'en:engineNumber',
    title: 'Engine number',
    generate: (ctx) => fit(requirePersona(ctx).vehicle.engineNumber)(ctx),
  },
  {
    id: 'en:vehicleRegistration',
    title: 'Vehicle registration',
    generate: (ctx) => fit(requirePersona(ctx).vehicle.registration)(ctx),
  },
  {
    id: 'en:vehicleTitle',
    title: 'Vehicle title',
    generate: (ctx) => fit(requirePersona(ctx).vehicle.title)(ctx),
  },
  {
    id: 'en:insurancePolicy',
    title: 'Insurance policy',
    generate: (ctx) => fit(requirePersona(ctx).vehicle.insurancePolicy)(ctx),
  },
  {
    id: 'en:insuranceCompany',
    title: 'Insurance company',
    generate: (ctx) => fit(requirePersona(ctx).vehicle.insuranceCompany)(ctx),
  },
  {
    id: 'en:insuranceValidUntil',
    title: 'Insurance valid until',
    generate: (ctx) => {
      const date = addMonths(ctx.now, ctx.rng.int(6, 12));
      return fitMaxLength(formatDate(date.day, date.month, date.year, ctx.field, 'en-US'), ctx.field);
    },
  },
  {
    id: 'en:nextMaintenanceDate',
    title: 'Next maintenance date',
    generate: (ctx) => {
      const date = addMonths(ctx.now, ctx.rng.int(3, 12));
      return fitMaxLength(formatDate(date.day, date.month, date.year, ctx.field, 'en-US'), ctx.field);
    },
  },
  // ---- Identifiers and bank details ----
  {
    id: 'en:driverLicense',
    title: 'Driver license (US)',
    generate: (ctx) => fit(requirePersona(ctx).driverLicense)(ctx),
  },
  {
    id: 'en:ssn',
    title: 'SSN (synthetic)',
    generate: (ctx) => fit(requirePersona(ctx).ssn ?? '')(ctx),
  },
  {
    id: 'en:iban',
    title: 'IBAN',
    generate: (ctx) => fit(requirePersona(ctx).iban)(ctx),
  },
  {
    id: 'en:swift',
    title: 'SWIFT/BIC',
    generate: (ctx) => fit(requirePersona(ctx).swift)(ctx),
  },
  {
    id: 'en:bankAccount',
    title: 'Bank account (US)',
    generate: (ctx) => fit(requirePersona(ctx).bankAccount)(ctx),
  },
  {
    id: 'en:usRouting',
    title: 'ABA routing number',
    generate: (ctx) => fit(requirePersona(ctx).usRouting ?? '')(ctx),
  },
  {
    id: 'en:nationalInsurance',
    title: 'National Insurance (UK)',
    generate: (ctx) => fit(requirePersona(ctx).nationalInsurance)(ctx),
  },
  {
    id: 'en:url',
    title: 'Website',
    generate: (ctx) => {
      const persona = requirePersona(ctx);
      return fit(`https://${persona.websiteWord}-${ctx.rng.int(10, 99)}.example.com/`)(ctx);
    },
  },
  {
    id: 'en:text',
    title: 'Text (EN)',
    generate: (ctx) => fit(ctx.rng.pick(TEXT_PHRASES_EN))(ctx),
  },
];

export { TEXT_PHRASES_EN };
