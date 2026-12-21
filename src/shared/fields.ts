// Shared, DOM-free descriptions of form fields and data types.

/** Semantic type of data that can be generated for a field. */
export type DataType =
  | 'firstName'
  | 'lastName'
  | 'middleName'
  | 'fullName'
  | 'email'
  | 'password'
  | 'phone'
  | 'birthDate'
  | 'city'
  | 'address'
  | 'postalCode'
  | 'login'
  | 'organization'
  | 'inn'
  | 'snils'
  | 'ogrn'
  | 'ogrnip'
  | 'kpp'
  | 'bik'
  | 'passport'
  | 'url'
  | 'number'
  | 'date'
  | 'time'
  | 'month'
  | 'range'
  | 'color'
  | 'text'
  | 'textarea'
  | 'consent'
  // Personal details
  | 'title'
  | 'middleInitial'
  | 'gender'
  | 'age'
  | 'birthDay'
  | 'birthMonth'
  | 'birthYear'
  | 'jobTitle'
  | 'income'
  // Address parts
  | 'addressLine1'
  | 'addressLine2'
  | 'addressLine3'
  | 'addressLevel1'
  | 'addressLevel3'
  | 'country'
  | 'countryName'
  // Phone parts
  | 'telCountryCode'
  | 'telNational'
  | 'telAreaCode'
  | 'telLocal'
  | 'telLocalPrefix'
  | 'telLocalSuffix'
  // Payment card
  | 'ccType'
  | 'ccName'
  | 'ccGivenName'
  | 'ccAdditionalName'
  | 'ccFamilyName'
  | 'ccNumber'
  | 'ccExp'
  | 'ccExpMonth'
  | 'ccExpYear'
  | 'ccCsc'
  | 'ccIssuer'
  | 'ccSupportPhone'
  // Vehicle
  | 'carMake'
  | 'carModel'
  | 'carYear'
  | 'vin'
  | 'licensePlate'
  | 'engineNumber'
  | 'vehicleRegistration'
  | 'vehicleTitle'
  | 'insurancePolicy'
  | 'insuranceCompany'
  | 'insuranceValidUntil'
  | 'nextMaintenanceDate'
  // Identifiers and bank details
  | 'driverLicense'
  | 'ssn'
  | 'iban'
  | 'swift'
  | 'bankAccount'
  | 'usRouting'
  | 'nationalInsurance'
  /** Radio group without a persona-linked semantic (deterministic free choice). Not a generator type. */
  | 'choice';

export const DATA_TYPES: readonly DataType[] = [
  'firstName',
  'lastName',
  'middleName',
  'fullName',
  'email',
  'password',
  'phone',
  'birthDate',
  'city',
  'address',
  'postalCode',
  'login',
  'organization',
  'inn',
  'snils',
  'ogrn',
  'ogrnip',
  'kpp',
  'bik',
  'passport',
  'url',
  'number',
  'date',
  'time',
  'month',
  'range',
  'color',
  'text',
  'textarea',
  'consent',
  'title',
  'middleInitial',
  'gender',
  'age',
  'birthDay',
  'birthMonth',
  'birthYear',
  'jobTitle',
  'income',
  'addressLine1',
  'addressLine2',
  'addressLine3',
  'addressLevel1',
  'addressLevel3',
  'country',
  'countryName',
  'telCountryCode',
  'telNational',
  'telAreaCode',
  'telLocal',
  'telLocalPrefix',
  'telLocalSuffix',
  'ccType',
  'ccName',
  'ccGivenName',
  'ccAdditionalName',
  'ccFamilyName',
  'ccNumber',
  'ccExp',
  'ccExpMonth',
  'ccExpYear',
  'ccCsc',
  'ccIssuer',
  'ccSupportPhone',
  'carMake',
  'carModel',
  'carYear',
  'vin',
  'licensePlate',
  'engineNumber',
  'vehicleRegistration',
  'vehicleTitle',
  'insurancePolicy',
  'insuranceCompany',
  'insuranceValidUntil',
  'nextMaintenanceDate',
  'driverLicense',
  'ssn',
  'iban',
  'swift',
  'bankAccount',
  'usRouting',
  'nationalInsurance',
  'choice',
];

/** Kinds of controls the content engine knows how to describe. */
export type ControlKind =
  | 'input'
  | 'textarea'
  | 'select'
  | 'checkbox'
  | 'radio'
  | 'contenteditable'
  | 'combobox';

/**
 * DOM-free snapshot of a candidate field. Built by the content engine from
 * structural attributes only (never from user-entered values).
 */
export interface FieldDescriptor {
  /** Stable key within the plan: frame index + DOM index + structural signature. */
  key: string;
  index: number;
  control: ControlKind;
  /** Lower-cased `type` attribute for inputs, null otherwise. */
  inputType: string | null;
  name: string;
  id: string;
  autocomplete: string;
  placeholder: string;
  ariaLabel: string;
  /** Text of the associated <label>, truncated and whitespace-normalized. */
  label: string;
  role: string;
  maxLength: number | null;
  min: number | null;
  max: number | null;
  multiple: boolean;
}

export function emptyDescriptor(overrides: Partial<FieldDescriptor> = {}): FieldDescriptor {
  return {
    key: '0:0',
    index: 0,
    control: 'input',
    inputType: 'text',
    name: '',
    id: '',
    autocomplete: '',
    placeholder: '',
    ariaLabel: '',
    label: '',
    role: '',
    maxLength: null,
    min: null,
    max: null,
    multiple: false,
    ...overrides,
  };
}
