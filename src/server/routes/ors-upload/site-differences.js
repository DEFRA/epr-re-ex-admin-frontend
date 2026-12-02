import escapeHtml from 'lodash/escape.js'

import { characterDiff } from '#server/common/helpers/character-diff.js'

/**
 * @import { DiffSegment } from '#server/common/helpers/character-diff.js'
 * @import { OverseasSiteRow } from './overseas-sites-csv.js'
 * @import { Difference } from './overseas-site-matching.js'
 */

/**
 * The two sites of a comparison, re-ex's first.
 * @typedef {[reEx: OverseasSiteRow, registrationService: OverseasSiteRow]} ComparedSites
 */

/** @typedef {Exclude<Difference, 'formerNameOnly'>} DifferingField */

/** @type {Record<DifferingField, string>} */
export const fieldLabels = {
  overseasReprocessorName: 'name',
  destinationCountry: 'country',
  addressLine1: 'address line 1',
  addressLine2: 'address line 2',
  cityOrTown: 'town',
  stateProvinceOrRegion: 'region',
  postcode: 'postcode',
  packagingWasteCategory: 'packaging waste category'
}

/** @type {DifferingField[]} */
const fieldsCorroboratingFormerName = ['addressLine1', 'cityOrTown']

const formerNameOnlyText = `Former name only, with no agreeing ${fieldsCorroboratingFormerName
  .map((field) => fieldLabels[field])
  .join(' or ')}`

/** @param {string} text */
const sentenceCase = (text) => `${text[0].toUpperCase()}${text.slice(1)}`

/** @param {DiffSegment[]} segments */
const segmentsHtml = (segments) =>
  segments
    .map(({ text, changed }) =>
      changed
        ? `<span class="app-site-differences__changed">${escapeHtml(text)}</span>`
        : escapeHtml(text)
    )
    .join('')

const blankHtml = '<span class="app-site-differences__blank">blank</span>'

/**
 * Whether a service holds a value, which, as in matching, a value of only
 * spaces is not.
 *
 * @param {string | null | undefined} value
 * @returns {value is string}
 */
const isHeld = (value) => Boolean(value?.trim())

/** @param {string | null | undefined} value */
const heldValueHtml = (value) => (isHeld(value) ? escapeHtml(value) : blankHtml)

/**
 * Each side's value of a field, with the characters the other side lacks
 * marked. A blank value has nothing to compare, so neither side is marked.
 *
 * @param {string | null | undefined} reExValue
 * @param {string | null | undefined} registrationServiceValue
 * @returns {{ reEx: string, registrationService: string }}
 */
const valuesHtml = (reExValue, registrationServiceValue) => {
  if (!isHeld(reExValue) || !isHeld(registrationServiceValue)) {
    return {
      reEx: heldValueHtml(reExValue),
      registrationService: heldValueHtml(registrationServiceValue)
    }
  }
  const { removed, added } = characterDiff(reExValue, registrationServiceValue)
  return {
    reEx: segmentsHtml(removed),
    registrationService: segmentsHtml(added)
  }
}

/**
 * Marks whose value it is without relying on colour. A screen reader hears
 * the service's name instead.
 *
 * @param {'−' | '+'} sign
 */
const signHtml = (sign) =>
  `<span class="app-site-differences__sign" aria-hidden="true">${sign}</span>`

/**
 * @param {ComparedSites} sites
 * @param {DifferingField} field
 */
const fieldHtml = ([reEx, registrationService], field) => {
  const values = valuesHtml(reEx[field], registrationService[field])
  return [
    `${escapeHtml(sentenceCase(fieldLabels[field]))}:`,
    `<del class="app-site-differences__re-ex">${signHtml('−')}<span class="govuk-visually-hidden">re-ex has </span>${values.reEx}</del>`,
    `<ins class="app-site-differences__registration-service">${signHtml('+')}<span class="govuk-visually-hidden">registration service has </span>${values.registrationService}</ins>`
  ].join(' ')
}

/**
 * @param {Difference} difference
 * @returns {difference is DifferingField}
 */
const isField = (difference) => difference !== 'formerNameOnly'

/**
 * The fields to show. A pair sharing only a former name also shows address
 * line 1 and the town, since either agreeing would have let it pair.
 *
 * @param {Difference[]} differences
 * @returns {DifferingField[]}
 */
const fieldsToShow = (differences) => {
  const fields = differences.filter(isField)
  return differences.includes('formerNameOnly')
    ? [
        ...fields,
        ...fieldsCorroboratingFormerName.filter(
          (field) => !fields.includes(field)
        )
      ]
    : fields
}

/**
 * Lists how two sites differ, one bullet per field, as a code review shows a
 * change: re-ex's value removed in red with a minus sign and the registration
 * service's added in green with a plus sign, with the characters that differ
 * marked more strongly.
 *
 * @param {ComparedSites} sites
 * @param {Difference[]} differences
 */
export const siteDifferencesHtml = (sites, differences) =>
  `<ul class="govuk-list govuk-list--bullet app-site-differences">${[
    ...fieldsToShow(differences).map((field) => fieldHtml(sites, field)),
    ...(differences.includes('formerNameOnly') ? [formerNameOnlyText] : [])
  ]
    .map((item) => `<li>${item}</li>`)
    .join('')}</ul>`
