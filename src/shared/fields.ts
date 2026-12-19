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
  | 'text'
  | 'textarea'
  | 'consent';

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
  'text',
  'textarea',
  'consent',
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
