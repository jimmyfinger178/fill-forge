import { describe, expect, it } from 'vitest';
import { emptyDescriptor, type DataType, type FieldDescriptor } from '../src/shared/fields';
import { classifyField } from '../src/core/classify/classify';

function d(overrides: Partial<FieldDescriptor>): FieldDescriptor {
  return emptyDescriptor(overrides);
}

describe('classifyField: autocomplete', () => {
  const cases: Array<[string, DataType]> = [
    ['email', 'email'],
    ['tel', 'phone'],
    ['given-name', 'firstName'],
    ['family-name', 'lastName'],
    ['additional-name', 'middleName'],
    ['name', 'fullName'],
    ['bday', 'birthDate'],
    ['bday-day', 'birthDate'],
    ['postal-code', 'postalCode'],
    ['organization', 'organization'],
    ['street-address', 'address'],
    ['address-level2', 'city'],
    ['username', 'login'],
    ['url', 'url'],
    ['new-password', 'password'],
    ['current-password', 'password'],
  ];
  it.each(cases)('autocomplete="%s" -> %s', (autocomplete, expected) => {
    expect(classifyField(d({ autocomplete }))).toBe(expected);
  });
});

describe('classifyField: names, labels and placeholders (RU and EN)', () => {
  const cases: Array<[string, DataType]> = [
    ['email', 'email'],
    ['user_email', 'email'],
    ['contactEmail', 'email'],
    ['Электронная почта', 'email'],
    ['phone', 'phone'],
    ['phone_number', 'phone'],
    ['userPhone', 'phone'],
    ['Телефон', 'phone'],
    ['Мобильный телефон', 'phone'],
    ['first_name', 'firstName'],
    ['firstName', 'firstName'],
    ['fname', 'firstName'],
    ['Имя', 'firstName'],
    ['last_name', 'lastName'],
    ['surname', 'lastName'],
    ['Фамилия', 'lastName'],
    ['middle_name', 'middleName'],
    ['patronymic', 'middleName'],
    ['Отчество', 'middleName'],
    ['full_name', 'fullName'],
    ['fio', 'fullName'],
    ['ФИО', 'fullName'],
    ['birth_date', 'birthDate'],
    ['birthday', 'birthDate'],
    ['date_of_birth', 'birthDate'],
    ['Дата рождения', 'birthDate'],
    ['city', 'city'],
    ['Город', 'city'],
    ['address', 'address'],
    ['street', 'address'],
    ['Адрес', 'address'],
    ['postal_code', 'postalCode'],
    ['zip', 'postalCode'],
    ['Индекс', 'postalCode'],
    ['login', 'login'],
    ['username', 'login'],
    ['Логин', 'login'],
    ['organization', 'organization'],
    ['company', 'organization'],
    ['Организация', 'organization'],
    ['inn', 'inn'],
    ['ИНН', 'inn'],
    ['snils', 'snils'],
    ['СНИЛС', 'snils'],
    ['ogrn', 'ogrn'],
    ['ОГРН', 'ogrn'],
    ['ogrnip', 'ogrnip'],
    ['ОГРНИП', 'ogrnip'],
    ['kpp', 'kpp'],
    ['КПП', 'kpp'],
    ['bik', 'bik'],
    ['БИК', 'bik'],
    ['passport', 'passport'],
    ['Паспорт', 'passport'],
    ['website', 'url'],
    ['Сайт', 'url'],
  ];
  it.each(cases)('"%s" -> %s', (value, expected) => {
    expect(classifyField(d({ name: value }))).toBe(expected);
    expect(classifyField(d({ label: value }))).toBe(expected);
    expect(classifyField(d({ id: value }))).toBe(expected);
  });

  it('reliable hints (name, label, autocomplete) win over example text in placeholder', () => {
    // "Адрес" with a placeholder that starts with "Город" is still an address, not a city.
    expect(classifyField(d({ name: 'address', label: 'Адрес', placeholder: 'Город, улица, дом, квартира', autocomplete: 'street-address' }))).toBe('address');
    expect(classifyField(d({ name: 'address', label: 'Адрес', placeholder: 'Город, улица, дом' }))).toBe('address');
    expect(classifyField(d({ name: 'first_name', label: 'Имя', placeholder: 'Иван' }))).toBe('firstName');
    expect(classifyField(d({ name: 'email', label: 'Email', placeholder: 'name@example.com' }))).toBe('email');
    expect(classifyField(d({ name: 'phone', label: 'Телефон', placeholder: '+7 (___) ___-__-__' }))).toBe('phone');
    // Placeholder is still used when there are no stronger hints.
    expect(classifyField(d({ placeholder: 'Введите email' }))).toBe('email');
    expect(classifyField(d({ name: 'field_1', placeholder: 'Введите email' }))).toBe('email');
  });

  it('works with placeholder and aria-label only', () => {
    expect(classifyField(d({ placeholder: 'Введите email' }))).toBe('email');
    expect(classifyField(d({ ariaLabel: 'Ваш телефон' }))).toBe('phone');
    expect(classifyField(d({ placeholder: 'ИНН', ariaLabel: 'ИНН' }))).toBe('inn');
  });

  it('handles camelCase and mixed separators', () => {
    expect(classifyField(d({ name: 'userFirstName' }))).toBe('firstName');
    expect(classifyField(d({ name: 'USER-LAST-NAME' }))).toBe('lastName');
    expect(classifyField(d({ name: 'birth.date' }))).toBe('birthDate');
    expect(classifyField(d({ name: 'postalCode' }))).toBe('postalCode');
  });
});

describe('classifyField: control semantics', () => {
  it('password input type always wins', () => {
    expect(classifyField(d({ inputType: 'password', name: 'email' }))).toBe('password');
    expect(classifyField(d({ inputType: 'password', label: 'Имя' }))).toBe('password');
  });

  it('textarea is multiline text, checkbox is consent, radio is unsupported', () => {
    expect(classifyField(d({ control: 'textarea', name: 'comment' }))).toBe('textarea');
    expect(classifyField(d({ control: 'textarea', name: 'email' }))).toBe('textarea');
    expect(classifyField(d({ control: 'checkbox', name: 'agree' }))).toBe('consent');
    expect(classifyField(d({ control: 'radio', name: 'gender' }))).toBeNull();
    expect(classifyField(d({ control: 'contenteditable' }))).toBe('textarea');
  });

  it('selects: city and date selects are classified, others are not guessed', () => {
    expect(classifyField(d({ control: 'select', name: 'city' }))).toBe('city');
    expect(classifyField(d({ control: 'select', label: 'Город' }))).toBe('city');
    expect(classifyField(d({ control: 'select', name: 'birth_date' }))).toBe('date');
    expect(classifyField(d({ control: 'select', name: 'country' }))).toBeNull();
    expect(classifyField(d({ control: 'select', name: 'something' }))).toBeNull();
    expect(classifyField(d({ control: 'combobox', label: 'Город', role: 'combobox' }))).toBe('city');
  });

  it('input types map to data types', () => {
    expect(classifyField(d({ inputType: 'email' }))).toBe('email');
    expect(classifyField(d({ inputType: 'tel' }))).toBe('phone');
    expect(classifyField(d({ inputType: 'url' }))).toBe('url');
    expect(classifyField(d({ inputType: 'date' }))).toBe('date');
    expect(classifyField(d({ inputType: 'number' }))).toBe('number');
  });
});

describe('classifyField: honesty about the unknown', () => {
  it('returns null for fields without confident signals', () => {
    expect(classifyField(d({ name: 'foo' }))).toBeNull();
    expect(classifyField(d({ name: 'x1' }))).toBeNull();
    expect(classifyField(d({ placeholder: '...' }))).toBeNull();
    expect(classifyField(d({ name: 'country' }))).toBeNull();
    expect(classifyField(d({ control: 'select', name: 'gender' }))).toBeNull();
    expect(classifyField(d({ inputType: 'color' }))).toBeNull();
    expect(classifyField(d({ inputType: 'range', name: 'volume' }))).toBeNull();
  });

  it('does not classify a city field as a birth date or vice versa', () => {
    expect(classifyField(d({ name: 'birth_city' }))).toBe('city');
    expect(classifyField(d({ name: 'birthDate' }))).toBe('birthDate');
  });

  it('does not treat email address fields as a street address', () => {
    expect(classifyField(d({ name: 'email_address' }))).toBe('email');
    expect(classifyField(d({ label: 'Адрес электронной почты' }))).toBe('email');
  });

  it('does not classify a company name as a person first name', () => {
    expect(classifyField(d({ name: 'company_name' }))).toBe('organization');
    expect(classifyField(d({ name: 'first_name' }))).toBe('firstName');
    expect(classifyField(d({ name: 'name' }))).toBe('fullName');
    expect(classifyField(d({ name: 'user_name' }))).toBe('login');
  });

  it('file uploads are never classified', () => {
    expect(classifyField(d({ inputType: 'file', name: 'passport' }))).toBeNull();
    expect(classifyField(d({ inputType: 'file', name: 'email' }))).toBeNull();
  });
});
