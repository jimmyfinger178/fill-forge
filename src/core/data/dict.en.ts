// Compact US-English data dictionaries used by the built-in persona and generators.
// Everything is bundled locally; nothing is fetched at runtime. All data is synthetic.

export const MALE_FIRST_NAMES_EN = [
  'James', 'Michael', 'Robert', 'John', 'David', 'William', 'Richard', 'Joseph', 'Thomas', 'Christopher',
  'Daniel', 'Matthew', 'Anthony', 'Mark', 'Donald', 'Steven', 'Andrew', 'Paul', 'Joshua', 'Kenneth',
  'Kevin', 'Brian', 'George', 'Timothy', 'Ronald', 'Edward', 'Jason', 'Jeffrey', 'Ryan', 'Jacob',
  'Gary', 'Nicholas', 'Eric', 'Jonathan', 'Stephen', 'Larry', 'Justin', 'Scott', 'Brandon', 'Benjamin',
  'Samuel', 'Gregory', 'Alexander', 'Patrick', 'Frank', 'Raymond', 'Jack', 'Dennis', 'Jerry', 'Tyler',
  'Aaron', 'Henry', 'Nathan', 'Douglas', 'Zachary', 'Peter', 'Kyle', 'Walter', 'Ethan', 'Jeremy',
] as const;

export const FEMALE_FIRST_NAMES_EN = [
  'Mary', 'Patricia', 'Jennifer', 'Linda', 'Elizabeth', 'Barbara', 'Susan', 'Jessica', 'Sarah', 'Karen',
  'Nancy', 'Lisa', 'Margaret', 'Betty', 'Sandra', 'Ashley', 'Dorothy', 'Kimberly', 'Emily', 'Donna',
  'Michelle', 'Carol', 'Amanda', 'Melissa', 'Deborah', 'Stephanie', 'Rebecca', 'Laura', 'Sharon', 'Cynthia',
  'Kathleen', 'Amy', 'Shirley', 'Angela', 'Helen', 'Anna', 'Brenda', 'Pamela', 'Nicole', 'Ruth',
  'Katherine', 'Samantha', 'Christine', 'Emma', 'Catherine', 'Debra', 'Virginia', 'Rachel', 'Carolyn', 'Janet',
  'Maria', 'Heather', 'Diane', 'Julie', 'Joyce', 'Victoria', 'Olivia', 'Kelly', 'Christina', 'Lauren',
] as const;

export const LAST_NAMES_EN = [
  'Smith', 'Johnson', 'Williams', 'Brown', 'Jones', 'Garcia', 'Miller', 'Davis', 'Rodriguez', 'Martinez',
  'Hernandez', 'Lopez', 'Gonzalez', 'Wilson', 'Anderson', 'Thomas', 'Taylor', 'Moore', 'Jackson', 'Martin',
  'Lee', 'Perez', 'Thompson', 'White', 'Harris', 'Sanchez', 'Clark', 'Ramirez', 'Lewis', 'Robinson',
  'Walker', 'Young', 'Allen', 'King', 'Wright', 'Scott', 'Torres', 'Nguyen', 'Hill', 'Flores',
  'Green', 'Adams', 'Nelson', 'Baker', 'Hall', 'Rivera', 'Campbell', 'Mitchell', 'Carter', 'Roberts',
  'Turner', 'Phillips', 'Evans', 'Parker', 'Edwards', 'Collins', 'Stewart', 'Morris', 'Murphy', 'Cook',
  'Rogers', 'Morgan', 'Peterson', 'Cooper', 'Reed', 'Bailey', 'Bell', 'Howard', 'Ward', 'Cox',
] as const;

export const MALE_MIDDLE_NAMES_EN = [
  'James', 'John', 'Robert', 'Michael', 'William', 'David', 'Richard', 'Joseph', 'Thomas', 'Charles',
  'Christopher', 'Daniel', 'Matthew', 'Anthony', 'Paul', 'Andrew', 'Steven', 'Kenneth', 'George', 'Edward',
] as const;

export const FEMALE_MIDDLE_NAMES_EN = [
  'Marie', 'Ann', 'Lynn', 'Grace', 'Rose', 'Jane', 'Elizabeth', 'Lee', 'Joy', 'Nicole',
  'Dawn', 'Kay', 'May', 'Faith', 'Hope', 'Claire', 'Renee', 'Elise', 'Anne', 'Louise',
] as const;

export interface UsCity {
  readonly city: string;
  readonly state: string;
  readonly stateName: string;
  /** Three-digit ZIP prefix; the last two digits are random. */
  readonly zip3: string;
}

export const US_CITIES: readonly UsCity[] = [
  { city: 'San Francisco', state: 'CA', stateName: 'California', zip3: '941' },
  { city: 'Los Angeles', state: 'CA', stateName: 'California', zip3: '900' },
  { city: 'San Diego', state: 'CA', stateName: 'California', zip3: '921' },
  { city: 'San Jose', state: 'CA', stateName: 'California', zip3: '951' },
  { city: 'Sacramento', state: 'CA', stateName: 'California', zip3: '958' },
  { city: 'Seattle', state: 'WA', stateName: 'Washington', zip3: '981' },
  { city: 'Portland', state: 'OR', stateName: 'Oregon', zip3: '972' },
  { city: 'Austin', state: 'TX', stateName: 'Texas', zip3: '787' },
  { city: 'Dallas', state: 'TX', stateName: 'Texas', zip3: '752' },
  { city: 'Houston', state: 'TX', stateName: 'Texas', zip3: '770' },
  { city: 'Denver', state: 'CO', stateName: 'Colorado', zip3: '802' },
  { city: 'Chicago', state: 'IL', stateName: 'Illinois', zip3: '606' },
  { city: 'Boston', state: 'MA', stateName: 'Massachusetts', zip3: '021' },
  { city: 'New York', state: 'NY', stateName: 'New York', zip3: '100' },
  { city: 'Brooklyn', state: 'NY', stateName: 'New York', zip3: '112' },
  { city: 'Philadelphia', state: 'PA', stateName: 'Pennsylvania', zip3: '191' },
  { city: 'Phoenix', state: 'AZ', stateName: 'Arizona', zip3: '850' },
  { city: 'Atlanta', state: 'GA', stateName: 'Georgia', zip3: '303' },
  { city: 'Miami', state: 'FL', stateName: 'Florida', zip3: '331' },
  { city: 'Orlando', state: 'FL', stateName: 'Florida', zip3: '328' },
  { city: 'Minneapolis', state: 'MN', stateName: 'Minnesota', zip3: '554' },
  { city: 'Nashville', state: 'TN', stateName: 'Tennessee', zip3: '372' },
  { city: 'Charlotte', state: 'NC', stateName: 'North Carolina', zip3: '282' },
  { city: 'Las Vegas', state: 'NV', stateName: 'Nevada', zip3: '891' },
  { city: 'Salt Lake City', state: 'UT', stateName: 'Utah', zip3: '841' },
  { city: 'Columbus', state: 'OH', stateName: 'Ohio', zip3: '432' },
  { city: 'Detroit', state: 'MI', stateName: 'Michigan', zip3: '482' },
  { city: 'Pittsburgh', state: 'PA', stateName: 'Pennsylvania', zip3: '152' },
  { city: 'Baltimore', state: 'MD', stateName: 'Maryland', zip3: '212' },
  { city: 'Raleigh', state: 'NC', stateName: 'North Carolina', zip3: '276' },
];

export const STREET_NAMES_EN = [
  'Market Street', 'Oak Avenue', 'Maple Drive', 'Sunset Boulevard', 'Pine Street', 'Cedar Lane',
  'Washington Avenue', 'Lakeview Drive', 'Hillcrest Road', 'Park Avenue', 'Elm Street', 'Broadway',
  'Lincoln Street', 'Jefferson Avenue', 'Madison Street', 'Franklin Street', 'Highland Avenue', 'Riverside Drive',
  'Chestnut Street', 'Willow Lane', 'Spring Street', 'Cherry Lane', 'Meadow Drive', 'Forest Avenue',
] as const;

export const APARTMENT_SUFFIXES_EN = ['A', 'B', 'C', 'D', 'E', 'F'] as const;

export const AREA_CODES_EN = ['415', '510', '650', '408', '628', '707', '212', '312', '617', '206', '303', '512', '305', '404', '619', '702'] as const;

export const ORGANIZATIONS_EN = [
  'Northwind Traders', 'Contoso Systems', 'Fabrikam Industries', 'Adventure Works', 'Globex Corporation',
  'Initech Solutions', 'Summit Analytics', 'Harbor Logistics', 'Brightline Media', 'Clearwater Labs',
  'Redwood Consulting', 'Silverpeak Software', 'Bluebird Health', 'Ironclad Manufacturing', 'Lighthouse Financial',
] as const;

export const JOB_TITLES_EN = [
  'Software Engineer', 'Marketing Manager', 'Registered Nurse', 'High School Teacher', 'Accountant',
  'Graphic Designer', 'Data Analyst', 'Project Manager', 'Sales Representative', 'Civil Engineer',
  'Attorney', 'Operations Coordinator', 'Product Designer', 'Systems Administrator', 'Financial Analyst',
] as const;

export const CARD_ISSUERS_EN = ['Chase', 'Bank of America', 'Wells Fargo', 'Citibank'] as const;

export interface CarModelEn {
  readonly make: string;
  readonly model: string;
  /** First three characters of the VIN (World Manufacturer Identifier). */
  readonly wmi: string;
}

/** US-market models that are actually assembled in North America with these WMIs. */
export const CAR_MODELS_EN: readonly CarModelEn[] = [
  { make: 'Toyota', model: 'Camry', wmi: '4T1' },
  { make: 'Honda', model: 'Civic', wmi: '1HG' },
  { make: 'Honda', model: 'Accord', wmi: '1HG' },
  { make: 'Ford', model: 'F-150', wmi: '1FT' },
  { make: 'Chevrolet', model: 'Silverado', wmi: '1GC' },
  { make: 'Tesla', model: 'Model 3', wmi: '5YJ' },
  { make: 'Nissan', model: 'Altima', wmi: '1N4' },
  { make: 'Subaru', model: 'Outback', wmi: '4S4' },
  { make: 'Jeep', model: 'Grand Cherokee', wmi: '1C4' },
  { make: 'BMW', model: 'X5', wmi: '5UX' },
  { make: 'Hyundai', model: 'Sonata', wmi: '5NP' },
  { make: 'Kia', model: 'Telluride', wmi: '5XY' },
];

export const PLATE_LETTERS_EN = 'ABCDEFGHJKLMNPRSTUVWXYZ';

export const INSURANCE_COMPANIES_EN = [
  'State Farm', 'GEICO', 'Progressive', 'Allstate', 'USAA', 'Liberty Mutual', 'Farmers Insurance', 'Nationwide',
] as const;

export const TEXT_PHRASES_EN = [
  'Test value for form validation',
  'Checking text input on this form',
  'Order note: please contact me after 3 PM',
  'Automated test filled by Dummy Deck',
  'Sample message for the support team',
] as const;
