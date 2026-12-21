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
    ['bday-day', 'birthDay'],
    ['bday-month', 'birthMonth'],
    ['bday-year', 'birthYear'],
    ['honorific-prefix', 'title'],
    ['sex', 'gender'],
    ['organization-title', 'jobTitle'],
    ['country', 'country'],
    ['country-name', 'countryName'],
    ['address-line1', 'addressLine1'],
    ['address-line2', 'addressLine2'],
    ['address-line3', 'addressLine3'],
    ['address-level1', 'addressLevel1'],
    ['address-level3', 'addressLevel3'],
    ['tel-country-code', 'telCountryCode'],
    ['tel-national', 'telNational'],
    ['tel-area-code', 'telAreaCode'],
    ['tel-local', 'telLocal'],
    ['tel-local-prefix', 'telLocalPrefix'],
    ['tel-local-suffix', 'telLocalSuffix'],
    ['cc-name', 'ccName'],
    ['cc-given-name', 'ccGivenName'],
    ['cc-additional-name', 'ccAdditionalName'],
    ['cc-family-name', 'ccFamilyName'],
    ['cc-number', 'ccNumber'],
    ['cc-exp', 'ccExp'],
    ['cc-exp-month', 'ccExpMonth'],
    ['cc-exp-year', 'ccExpYear'],
    ['cc-csc', 'ccCsc'],
    ['cc-type', 'ccType'],
    ['billing cc-number', 'ccNumber'],
    ['shipping address-line1', 'addressLine1'],
    ['national-insurance-number', 'nationalInsurance'],
    ['passport-number', 'passport'],
    ['vin', 'vin'],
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

  it('textarea is multiline text, checkbox is consent, radio groups are semantic or free choice', () => {
    expect(classifyField(d({ control: 'textarea', name: 'comment' }))).toBe('textarea');
    expect(classifyField(d({ control: 'textarea', name: 'email' }))).toBe('textarea');
    expect(classifyField(d({ control: 'checkbox', name: 'agree' }))).toBe('consent');
    expect(classifyField(d({ control: 'radio', name: 'gender' }))).toBe('gender');
    expect(classifyField(d({ control: 'radio', name: 'salutation', label: 'Обращение' }))).toBe('title');
    expect(classifyField(d({ control: 'radio', name: 'delivery', label: 'Способ доставки' }))).toBe('choice');
    expect(classifyField(d({ control: 'radio', name: 'x', label: 'Пол' }))).toBe('gender');
    expect(classifyField(d({ control: 'contenteditable' }))).toBe('textarea');
  });

  it('selects: city and date selects are classified, others are not guessed', () => {
    expect(classifyField(d({ control: 'select', name: 'city' }))).toBe('city');
    expect(classifyField(d({ control: 'select', label: 'Город' }))).toBe('city');
    expect(classifyField(d({ control: 'select', name: 'birth_date' }))).toBe('date');
    expect(classifyField(d({ control: 'select', name: 'country' }))).toBe('country');
    expect(classifyField(d({ control: 'select', name: 'something' }))).toBeNull();
    expect(classifyField(d({ control: 'combobox', label: 'Город', role: 'combobox' }))).toBe('city');
    // Lists with semantic options are classified; non-list types are never guessed for a select.
    expect(classifyField(d({ control: 'select', autocomplete: 'cc-exp-month' }))).toBe('ccExpMonth');
    expect(classifyField(d({ control: 'select', autocomplete: 'cc-exp-year' }))).toBe('ccExpYear');
    expect(classifyField(d({ control: 'select', autocomplete: 'cc-type' }))).toBe('ccType');
    expect(classifyField(d({ control: 'select', autocomplete: 'bday-month' }))).toBe('birthMonth');
    expect(classifyField(d({ control: 'select', autocomplete: 'bday-year' }))).toBe('birthYear');
    expect(classifyField(d({ control: 'select', autocomplete: 'address-level1' }))).toBe('addressLevel1');
    expect(classifyField(d({ control: 'select', autocomplete: 'country-name' }))).toBe('countryName');
    expect(classifyField(d({ control: 'select', name: 'gender' }))).toBe('gender');
    expect(classifyField(d({ control: 'select', name: 'title' }))).toBe('title');
    expect(classifyField(d({ control: 'select', name: 'card_type' }))).toBe('ccType');
    expect(classifyField(d({ control: 'select', name: 'email' }))).toBeNull();
    expect(classifyField(d({ control: 'select', name: 'cc_number' }))).toBeNull();
  });

  it('input types map to data types', () => {
    expect(classifyField(d({ inputType: 'email' }))).toBe('email');
    expect(classifyField(d({ inputType: 'tel' }))).toBe('phone');
    expect(classifyField(d({ inputType: 'url' }))).toBe('url');
    expect(classifyField(d({ inputType: 'date' }))).toBe('date');
    expect(classifyField(d({ inputType: 'date', autocomplete: 'bday' }))).toBe('birthDate');
    expect(classifyField(d({ inputType: 'date', name: 'event_date_iso', label: 'Дата события (date)' }))).toBe('date');
    expect(classifyField(d({ inputType: 'number' }))).toBe('number');
  });
});

describe('classifyField: honesty about the unknown', () => {
  it('returns null for fields without confident signals', () => {
    expect(classifyField(d({ name: 'foo' }))).toBeNull();
    expect(classifyField(d({ name: 'x1' }))).toBeNull();
    expect(classifyField(d({ placeholder: '...' }))).toBeNull();
    expect(classifyField(d({ name: 'country' }))).toBe('countryName');
    expect(classifyField(d({ control: 'select', name: 'gender' }))).toBe('gender');
    expect(classifyField(d({ inputType: 'color' }))).toBe('color');
    expect(classifyField(d({ inputType: 'range', name: 'volume' }))).toBe('range');
    expect(classifyField(d({ inputType: 'time', name: 'foo' }))).toBe('time');
    expect(classifyField(d({ inputType: 'month', name: 'foo' }))).toBe('month');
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

describe('classifyField: payment card, vehicle, address parts and identifiers', () => {
  const cases: Array<[string, DataType]> = [
    ['credit_card_number', 'ccNumber'],
    ['cc_number', 'ccNumber'],
    ['cardNumber', 'ccNumber'],
    ['cardholder_name', 'ccName'],
    ['name_on_card', 'ccName'],
    ['card_type', 'ccType'],
    ['card_brand', 'ccType'],
    ['card_cvc', 'ccCsc'],
    ['cvv2', 'ccCsc'],
    ['security_code', 'ccCsc'],
    ['card_exp_month', 'ccExpMonth'],
    ['expiration_year', 'ccExpYear'],
    ['cc_exp', 'ccExp'],
    ['card_issuer', 'ccIssuer'],
    ['issuing_bank', 'ccIssuer'],
    ['address_line_1', 'addressLine1'],
    ['address_line_2', 'addressLine2'],
    ['address_line_3', 'addressLine3'],
    ['state', 'addressLevel1'],
    ['province', 'addressLevel1'],
    ['region', 'addressLevel1'],
    ['country_name', 'countryName'],
    ['country_code', 'country'],
    ['car_make', 'carMake'],
    ['vehicle_model', 'carModel'],
    ['car_year', 'carYear'],
    ['vin', 'vin'],
    ['license_plate', 'licensePlate'],
    ['plate_number', 'licensePlate'],
    ['engine_number', 'engineNumber'],
    ['insurance_policy', 'insurancePolicy'],
    ['insurance_company', 'insuranceCompany'],
    ['insurance_valid_until', 'insuranceValidUntil'],
    ['next_maintenance_date', 'nextMaintenanceDate'],
    ['driver_license', 'driverLicense'],
    ['drivers_license_number', 'driverLicense'],
    ['ssn', 'ssn'],
    ['social_security_number', 'ssn'],
    ['iban', 'iban'],
    ['swift', 'swift'],
    ['bic', 'swift'],
    ['routing_number', 'usRouting'],
    ['bank_account', 'bankAccount'],
    ['national_insurance_number', 'nationalInsurance'],
    ['nino', 'nationalInsurance'],
    ['gender', 'gender'],
    ['sex', 'gender'],
    ['age', 'age'],
    ['job_title', 'jobTitle'],
    ['position', 'jobTitle'],
    ['income', 'income'],
    ['salutation', 'title'],
    ['middle_initial', 'middleInitial'],
  ];
  it.each(cases)('"%s" -> %s', (value, expected) => {
    expect(classifyField(d({ name: value }))).toBe(expected);
    expect(classifyField(d({ label: value.toUpperCase() }))).toBe(expected);
  });

  it('does not confuse vehicle title, job title and honorific title', () => {
    expect(classifyField(d({ label: 'Title' }))).toBe('title');
    expect(classifyField(d({ label: 'Job Title' }))).toBe('jobTitle');
    expect(classifyField(d({ label: 'Position' }))).toBe('jobTitle');
    expect(classifyField(d({ label: 'Vehicle Title' }))).toBe('vehicleTitle');
    expect(classifyField(d({ name: 'vehicleTitle' }))).toBe('vehicleTitle');
    expect(classifyField(d({ label: 'Page Title' }))).not.toBe('title');
  });

  it('cc-* autocomplete wins over person, phone and address rules', () => {
    expect(classifyField(d({ autocomplete: 'cc-name', name: 'name' }))).toBe('ccName');
    expect(classifyField(d({ autocomplete: 'cc-given-name', name: 'first_name' }))).toBe('ccGivenName');
    expect(classifyField(d({ autocomplete: 'cc-family-name', name: 'last_name' }))).toBe('ccFamilyName');
    expect(classifyField(d({ autocomplete: 'cc-number', name: 'number' }))).toBe('ccNumber');
    expect(classifyField(d({ autocomplete: 'cc-exp-month', name: 'month' }))).toBe('ccExpMonth');
    expect(classifyField(d({ autocomplete: 'cc-exp-year', name: 'year' }))).toBe('ccExpYear');
    expect(classifyField(d({ autocomplete: 'cc-csc', name: 'code' }))).toBe('ccCsc');
  });

  it('distinguishes country code from country name', () => {
    expect(classifyField(d({ name: 'country', maxLength: 2 }))).toBe('country');
    expect(classifyField(d({ name: 'country' }))).toBe('countryName');
    expect(classifyField(d({ autocomplete: 'country' }))).toBe('country');
    expect(classifyField(d({ autocomplete: 'country-name' }))).toBe('countryName');
    expect(classifyField(d({ autocomplete: 'country', maxLength: 56 }))).toBe('country');
  });

  it('birth date parts are detected by name suffix, autocomplete or label', () => {
    expect(classifyField(d({ name: 'birth_month' }))).toBe('birthMonth');
    expect(classifyField(d({ name: 'dob_year' }))).toBe('birthYear');
    expect(classifyField(d({ name: 'birth_day' }))).toBe('birthDay');
    expect(classifyField(d({ name: '66mm', label: 'Date Of Birth' }))).toBe('birthMonth');
    expect(classifyField(d({ name: '67dd', label: 'Date Of Birth' }))).toBe('birthDay');
    expect(classifyField(d({ name: '68yy', label: 'Date Of Birth' }))).toBe('birthYear');
    expect(classifyField(d({ label: 'Birth Month' }))).toBe('birthMonth');
    expect(classifyField(d({ label: 'Birth Day' }))).toBe('birthDay');
    expect(classifyField(d({ label: 'Birth Year' }))).toBe('birthYear');
    expect(classifyField(d({ name: 'birth_place', label: 'Birth Place' }))).toBe('city');
    expect(classifyField(d({ name: 'birthDate' }))).toBe('birthDate');
  });

  it('classifies the RoboForm all-fields test page names', () => {
    const cases: Array<[Partial<FieldDescriptor>, DataType]> = [
      [{ name: '01___title', label: 'Title' }, 'title'],
      [{ name: '02frstname', label: 'First Name' }, 'firstName'],
      [{ name: '03middle_i', label: 'Middle Initial' }, 'middleInitial'],
      [{ name: '04lastname', label: 'Last Name' }, 'lastName'],
      [{ name: '04fullname', label: 'Full Name' }, 'fullName'],
      [{ name: '05_company', label: 'Company' }, 'organization'],
      [{ name: '06position', label: 'Position' }, 'jobTitle'],
      [{ name: '10address1', label: 'Address Line 1' }, 'addressLine1'],
      [{ name: '11address2', label: 'Address Line 2' }, 'addressLine2'],
      [{ name: '13adr_city', label: 'City' }, 'city'],
      [{ name: '14adrstate', label: 'State / Province' }, 'addressLevel1'],
      [{ name: '15_country', label: 'Country' }, 'countryName'],
      [{ name: '16addr_zip', label: 'Zip' }, 'postalCode'],
      [{ name: '20homephon', label: 'Home Phone' }, 'phone'],
      [{ name: '21workphon', label: 'Work Telephone' }, 'phone'],
      [{ name: '22faxphone', label: 'Fax' }, 'phone'],
      [{ name: '23cellphon', label: 'Cell Phone' }, 'phone'],
      [{ name: '24emailadr', label: 'E-mail' }, 'email'],
      [{ name: '25web_site', label: 'Web Site' }, 'url'],
      [{ name: '30_user_id', label: 'User ID' }, 'login'],
      [{ name: '31password', label: 'Password', inputType: 'password' }, 'password'],
      [{ name: '40cc__type', label: 'Credit Card Type', control: 'select' }, 'ccType'],
      [{ name: '41ccnumber', label: 'Credit Card Number' }, 'ccNumber'],
      [{ name: '43cvc', label: 'Card Verification Code' }, 'ccCsc'],
      [{ name: '42ccexp_mm', label: 'Card Expiration Date', control: 'select' }, 'ccExpMonth'],
      [{ name: '43ccexp_yy', label: 'Card Expiration Date', control: 'select' }, 'ccExpYear'],
      [{ name: '44cc_uname', label: 'Card User Name' }, 'ccName'],
      [{ name: '45ccissuer', label: 'Card Issuing Bank' }, 'ccIssuer'],
      [{ name: '46cccstsvc', label: 'Card Customer Service Phone' }, 'ccSupportPhone'],
      [{ name: '60pers_sex', label: 'Sex' }, 'gender'],
      [{ name: '61pers_ssn', label: 'Social Security Number' }, 'ssn'],
      [{ name: '62driv_lic', label: 'Driver License Number' }, 'driverLicense'],
      [{ name: '66mm', label: 'Date Of Birth', control: 'select' }, 'birthMonth'],
      [{ name: '67dd', label: 'Date Of Birth', control: 'select' }, 'birthDay'],
      [{ name: '68yy', label: 'Date Of Birth', control: 'select' }, 'birthYear'],
      [{ name: '66pers_age', label: 'Age' }, 'age'],
      [{ name: '67birth_pl', label: 'Birth Place' }, 'city'],
      [{ name: '68__income', label: 'Income' }, 'income'],
      [{ name: '71__custom', label: 'Custom Message' }, 'text'],
      [{ name: '72__commnt', label: 'Comments' }, 'text'],
    ];
    for (const [descriptor, expected] of cases) {
      expect(classifyField(d(descriptor)), JSON.stringify(descriptor)).toBe(expected);
    }
  });

  it('classifies the Mozilla autocomplete-all and credit card pages', () => {
    const autoCases: Array<[string, DataType]> = [
      ['given-name', 'firstName'],
      ['additional-name', 'middleName'],
      ['family-name', 'lastName'],
      ['name', 'fullName'],
      ['organization', 'organization'],
      ['street-address', 'address'],
      ['address-line1', 'addressLine1'],
      ['address-line2', 'addressLine2'],
      ['address-line3', 'addressLine3'],
      ['address-level3', 'addressLevel3'],
      ['address-level2', 'city'],
      ['address-level1', 'addressLevel1'],
      ['postal-code', 'postalCode'],
      ['country', 'country'],
      ['country-name', 'countryName'],
      ['email', 'email'],
      ['tel', 'phone'],
      ['tel-country-code', 'telCountryCode'],
      ['tel-national', 'telNational'],
      ['tel-area-code', 'telAreaCode'],
      ['tel-local', 'telLocal'],
      ['tel-local-prefix', 'telLocalPrefix'],
      ['tel-local-suffix', 'telLocalSuffix'],
      ['cc-name', 'ccName'],
      ['cc-given-name', 'ccGivenName'],
      ['cc-additional-name', 'ccAdditionalName'],
      ['cc-family-name', 'ccFamilyName'],
      ['cc-number', 'ccNumber'],
      ['cc-exp-month', 'ccExpMonth'],
      ['cc-exp-year', 'ccExpYear'],
      ['cc-exp', 'ccExp'],
      ['cc-csc', 'ccCsc'],
      ['username', 'login'],
      ['current-password', 'password'],
      ['new-password', 'password'],
    ];
    for (const [autocomplete, expected] of autoCases) {
      expect(classifyField(d({ autocomplete, label: autocomplete })), autocomplete).toBe(expected);
    }
  });
});
