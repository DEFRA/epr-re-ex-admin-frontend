/**
 * Other names for a country, under the name the registration service offers
 * for it. Case, punctuation and accents are ignored when comparing, so an
 * alias needs listing only when its letters differ.
 *
 * @type {Record<string, string[]>}
 */
export const countryAliases = {
  'United States': ['USA', 'US', 'United States of America'],
  'United Kingdom': [
    'UK',
    'Great Britain',
    'United Kingdom of Great Britain and Northern Ireland'
  ],
  'United Arab Emirates': ['UAE'],
  Turkey: ['Türkiye'],
  Netherlands: ['Holland', 'The Netherlands'],
  'Czech Republic': ['Czechia'],
  "Côte d'Ivoire": ['Ivory Coast'],
  'South Korea': ['Republic of Korea', 'Korea'],
  'North Korea': ["Democratic People's Republic of Korea"],
  Russia: ['Russian Federation'],
  China: ["People's Republic of China"],
  Iran: ['Islamic Republic of Iran'],
  Syria: ['Syrian Arab Republic'],
  Laos: ["Lao People's Democratic Republic"],
  Moldova: ['Republic of Moldova'],
  Tanzania: ['United Republic of Tanzania'],
  Bolivia: ['Plurinational State of Bolivia'],
  Venezuela: ['Bolivarian Republic of Venezuela'],
  'Congo (Democratic Republic)': [
    'Democratic Republic of the Congo',
    'DR Congo',
    'DRC'
  ],
  'Congo (Republic)': ['Republic of the Congo'],
  'North Macedonia': ['Macedonia'],
  Eswatini: ['Swaziland'],
  'Cabo Verde': ['Cape Verde'],
  Myanmar: ['Burma'],
  Brunei: ['Brunei Darussalam'],
  'Timor-Leste': ['East Timor'],
  'Vatican City': ['Holy See'],
  Micronesia: ['Federated States of Micronesia'],
  Gambia: ['The Gambia'],
  Bahamas: ['The Bahamas'],
  Palestine: ['State of Palestine']
}

/**
 * Legal forms that end a company's name, as whole words. A name can end in
 * several, such as "Co Ltd". A form of several words is stripped whole before
 * any of its words alone, so "Pvt" goes with "Pvt Ltd".
 */
export const companySuffixes = [
  'Limited',
  'Ltd',
  'Private Limited',
  'Pvt Ltd',
  'Pty Ltd',
  'Co',
  'Company',
  'LLC',
  'LLP',
  'Inc',
  'Incorporated',
  'Corp',
  'Corporation',
  'PLC',
  'GmbH',
  'AG',
  'SA',
  'SAS',
  'SARL',
  'SL',
  'SRL',
  'SpA',
  'BV',
  'NV',
  'AS',
  'Sdn Bhd',
  'Bhd',
  'Tbk'
]

/** Legal forms that start a company's name, as whole words. */
export const companyPrefixes = ['PT']

/** @param {string | null | undefined} value */
const foldAccents = (value) =>
  (value ?? '').normalize('NFD').replaceAll(/\p{M}/gu, '').toLowerCase()

/**
 * The words of a value. A full stop or apostrophe joins the letters either
 * side of it, so "S.A." is one word, as is "O'Neill".
 *
 * @param {string | null | undefined} value
 */
const wordsOf = (value) =>
  foldAccents(value)
    .replaceAll(/[.'’]/gu, '')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)

/** @param {string | null | undefined} value */
export const normalise = (value) => wordsOf(value).join('')

const countryByAlias = new Map(
  Object.entries(countryAliases).flatMap(([country, aliases]) =>
    aliases.map((alias) => [normalise(alias), normalise(country)])
  )
)

/** @param {string | null | undefined} country */
export const countryKeyOf = (country) => {
  const key = normalise(country)
  return countryByAlias.get(key) ?? key
}

const suffixWords = companySuffixes
  .map((suffix) => wordsOf(suffix))
  .toSorted((a, b) => b.length - a.length)
const prefixWords = companyPrefixes.map((prefix) => wordsOf(prefix))

/**
 * @param {string[]} words
 * @param {string[]} form
 * @param {number} at
 */
const formIsAt = (words, form, at) =>
  at >= 0 && form.every((word, i) => words[at + i] === word)

/**
 * @param {string[]} words
 * @returns {string[]}
 */
const withoutSuffixes = (words) => {
  const suffix = suffixWords.find((form) =>
    formIsAt(words, form, words.length - form.length)
  )
  return suffix
    ? withoutSuffixes(words.slice(0, words.length - suffix.length))
    : words
}

/**
 * The words of a name without the company forms at either end. A name that is
 * nothing but company forms keeps them, so it is not left blank.
 *
 * @param {string[]} words
 */
const withoutCompanyForms = (words) => {
  const prefix = prefixWords.find((form) => formIsAt(words, form, 0))
  const rest = withoutSuffixes(prefix ? words.slice(prefix.length) : words)
  return rest.length > 0 ? rest : words
}

/** @param {string | null | undefined} name */
export const nameKeyOf = (name) => withoutCompanyForms(wordsOf(name)).join('')
