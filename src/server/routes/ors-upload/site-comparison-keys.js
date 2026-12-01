/**
 * Other names for a country, under the name the registration service's
 * frontend offers for it, in DEFRA/epr-register-enrol-frontend. Case,
 * punctuation, accents and a leading "The" are ignored when comparing, so an
 * alias needs listing only when its letters differ otherwise.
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
  Turkey: ['Türkiye', 'Republic of Türkiye'],
  Netherlands: ['Holland', 'Kingdom of the Netherlands'],
  Ireland: ['Republic of Ireland', 'Eire'],
  Slovakia: ['Slovak Republic'],
  Taiwan: ['Taiwan, Province of China'],
  'Czech Republic': ['Czechia'],
  "Côte d'Ivoire": ['Ivory Coast'],
  'South Korea': ['Republic of Korea', 'Korea, Republic of', 'Korea'],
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
  Myanmar: ['Burma', 'Myanmar (Burma)'],
  Brunei: ['Brunei Darussalam'],
  'Timor-Leste': ['East Timor'],
  'Vatican City': ['Holy See'],
  Micronesia: ['Federated States of Micronesia'],
  Palestine: ['State of Palestine']
}

/**
 * Legal forms that end a company's name, as whole words. A name can end in
 * several, such as "Co Ltd". A form of several words is stripped whole before
 * any of its words alone, so "Pvt" goes with "Pvt Ltd".
 */
/** @type {string[]} */
export const companySuffixes = [
  'Limited',
  'Ltd',
  'Private Limited',
  'Private Ltd',
  'Pvt Limited',
  'Pvt Ltd',
  'Pte Ltd',
  'Pty Ltd',
  'Ltda',
  'Ltd Şti',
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
  'KG',
  'SA',
  'SAS',
  'SARL',
  'SL',
  'SRL',
  'sro',
  'Sp z oo',
  'SpA',
  'BV',
  'NV',
  'AS',
  'Sdn Bhd',
  'Bhd',
  'Tbk',
  'JSC'
]

/**
 * Legal forms that start a company's name, as whole words.
 * @type {string[]}
 */
export const companyPrefixes = [
  'PT',
  'Công ty',
  'Công ty cổ phần',
  'Công ty TNHH'
]

/**
 * Latin letters that carry no accent to strip, under the letters they are
 * spelled with when written without accents.
 * @type {Record<string, string>}
 */
const plainSpellings = {
  đ: 'd',
  ø: 'o',
  ł: 'l',
  ß: 'ss',
  æ: 'ae',
  œ: 'oe',
  þ: 'th',
  ı: 'i'
}

/**
 * Removes the accents from Latin letters, and spells the Latin letters that
 * have none to strip in plain letters. A mark on a letter of another
 * script, such as a Japanese voicing mark or the breve of Cyrillic "й", makes
 * a different letter, so it stays.
 *
 * @param {string | null | undefined} value
 * @returns {string}
 */
const foldAccents = (value) =>
  (value ?? '')
    .normalize('NFD')
    .replaceAll(/(\p{Script=Latin})[\u0300-\u036f]+/gu, '$1')
    .normalize('NFC')
    .toLowerCase()
    .replaceAll(/[đøłßæœþı]/gu, (letter) => plainSpellings[letter])

/**
 * The words of a value. An apostrophe joins the letters either side of it, as
 * in "O'Neill". A full stop or slash after a single letter joins it to the
 * next, as in "S.A." and "A/S". Any other full stop separates words, as in
 * "Acme.Ltd".
 *
 * @param {string | null | undefined} value
 * @returns {string[]}
 */
const wordsOf = (value) =>
  foldAccents(value)
    .replaceAll(/['’]/gu, '')
    .replaceAll(/(?<![\p{L}\p{N}])(\p{L})[./]/gu, '$1')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)

/**
 * @param {string | null | undefined} value
 * @returns {string}
 */
export const normalise = (value) => wordsOf(value).join('')

/** @type {Map<string, string>} */
const countryByAlias = new Map(
  Object.entries(countryAliases).flatMap(([country, aliases]) =>
    aliases.map((alias) => [normalise(alias), normalise(country)])
  )
)

/**
 * @param {string | null | undefined} country
 * @returns {string}
 */
export const countryKeyOf = (country) => {
  const words = wordsOf(country)
  const startsWithThe = words[0] === 'the' && words.length > 1
  const key = (startsWithThe ? words.slice(1) : words).join('')
  return countryByAlias.get(key) ?? key
}

const suffixWords = companySuffixes
  .map((suffix) => wordsOf(suffix))
  .toSorted((a, b) => b.length - a.length)
const prefixWords = companyPrefixes
  .map((prefix) => wordsOf(prefix))
  .toSorted((a, b) => b.length - a.length)

/**
 * Whether a form sits at this word of a name and leaves at least one word of
 * the name besides it.
 *
 * @param {string[]} words
 * @param {string[]} form
 * @param {number} at
 */
const formLeavesAWordAt = (words, form, at) =>
  form.length < words.length && form.every((word, i) => words[at + i] === word)

/**
 * @param {string[]} words
 * @returns {string[]}
 */
const withoutSuffixes = (words) => {
  const suffix = suffixWords.find((form) =>
    formLeavesAWordAt(words, form, words.length - form.length)
  )
  return suffix
    ? withoutSuffixes(words.slice(0, words.length - suffix.length))
    : words
}

/**
 * The words of a name without the company forms at either end. A name that is
 * nothing but company forms keeps its last word, so it is not left blank.
 *
 * @param {string[]} words
 * @returns {string[]}
 */
const withoutCompanyForms = (words) => {
  const prefix = prefixWords.find((form) => formLeavesAWordAt(words, form, 0))
  return withoutSuffixes(prefix ? words.slice(prefix.length) : words)
}

/**
 * @param {string | null | undefined} name
 * @returns {string}
 */
export const nameKeyOf = (name) => withoutCompanyForms(wordsOf(name)).join('')

/**
 * Words that open a bracketed clause giving a company's former name, as in
 * "Acme (formerly Beta)". "f/k/a" and "F.K.A." read as "fka".
 * @type {string[]}
 */
export const formerNameMarkers = [
  'formerly',
  'formerly known as',
  'previously',
  'previously known as',
  'fka'
]

const markerWords = formerNameMarkers
  .map((marker) => wordsOf(marker))
  .toSorted((a, b) => b.length - a.length)

/** The bracketed clause that ends a name, if it ends in one. */
const closingClause = /\(([^()]*)\)\s*$/u

/**
 * The keys a name is known by. The first is its current name, blank when it
 * has none, and the next is any former name it gives in a closing clause such
 * as "(formerly Beta)".
 *
 * @param {string | null | undefined} name
 * @returns {string[]}
 */
export const nameKeysOf = (name) => {
  const clause = closingClause.exec(name ?? '')
  const clauseWords = wordsOf(clause?.[1])
  const marker = markerWords.find((form) =>
    form.every((word, i) => clauseWords[i] === word)
  )
  if (!clause || !marker) {
    return [nameKeyOf(name)]
  }
  const currentKey = nameKeyOf(clause.input.slice(0, clause.index))
  const formerKey = withoutCompanyForms(clauseWords.slice(marker.length)).join(
    ''
  )
  return formerKey && formerKey !== currentKey
    ? [currentKey, formerKey]
    : [currentKey]
}
