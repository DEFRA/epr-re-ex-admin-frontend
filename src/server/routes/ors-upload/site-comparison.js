import { countryKeyOf, nameKeysOf, normalise } from './site-comparison-keys.js'

/**
 * @import { OverseasSiteRow } from './overseas-sites-csv.js'
 */

/**
 * @typedef {'noConflictingDetails'
 *   | 'noConflictingDetailsUnderFormerName'
 *   | 'sameName'
 *   | 'sameFormerName'
 *   | 'sameAddressLine1'
 *   | 'sameOrsId'
 * } NearMatchReason
 */

/** @typedef {typeof fieldsComparedWhenBothHeld[number]} FieldComparedWhenBothHeld */

/**
 * A detail that stops two sites being the same site:
 * - overseasReprocessorName: they share no name, or one holds none
 * - destinationCountry: one holds no country, or they differ
 * - a field compared when both hold it: both hold it and it differs
 * - formerNameOnly: they share only a former name, and neither address line 1
 *   nor the town is held on both and agrees
 * @typedef {'overseasReprocessorName'
 *   | 'destinationCountry'
 *   | FieldComparedWhenBothHeld
 *   | 'formerNameOnly'
 * } Difference
 */

/**
 * @typedef {{
 *   orsId: string | null,
 *   overseasReprocessorName: OverseasSiteRow['overseasReprocessorName'],
 *   addressLine1: OverseasSiteRow['addressLine1'],
 *   countryKey: string,
 *   nameKeys: string[],
 *   line1Key: string,
 *   townKey: string,
 *   keysComparedWhenBothHeld: string[],
 *   detailsKey: string | null
 * }} Comparable
 */

/**
 * @template S
 * A site with what it is compared on, and every number it has held.
 * @typedef {{ site: S, key: Comparable, numbers: string[] }} KeyedSite
 */

/**
 * The fields that tell two sites apart only when both hold them. The
 * registration service holds no postcode or region today, so for now only the
 * others can tell sites apart.
 */
const fieldsComparedWhenBothHeld = /** @type {const} */ ([
  'addressLine1',
  'addressLine2',
  'cityOrTown',
  'stateProvinceOrRegion',
  'postcode',
  'packagingWasteCategory'
])

/**
 * What a site is compared on. Its details key is what the copies of one
 * registration service site share across applications, and it uses the
 * site's current name, not a former one. A site with neither a name nor an
 * address line 1 has no details to share.
 *
 * @param {OverseasSiteRow} site
 * @returns {Comparable}
 */
export const comparable = (site) => {
  const countryKey = countryKeyOf(site.destinationCountry)
  const nameKeys = nameKeysOf(site.overseasReprocessorName)
  const [currentNameKey] = nameKeys
  const line1Key = normalise(site.addressLine1)
  return {
    orsId: site.orsId ?? null,
    overseasReprocessorName: site.overseasReprocessorName,
    addressLine1: site.addressLine1,
    countryKey,
    nameKeys,
    line1Key,
    townKey: normalise(site.cityOrTown),
    keysComparedWhenBothHeld: fieldsComparedWhenBothHeld.map((field) =>
      normalise(site[field])
    ),
    detailsKey:
      currentNameKey || line1Key
        ? [countryKey, currentNameKey, line1Key].join('|')
        : null
  }
}

/**
 * How two sites share a name: under the current name of both, or only under a
 * former name one of them gives.
 *
 * @param {Comparable} a
 * @param {Comparable} b
 * @returns {'current' | 'former' | null}
 */
const sharedNameOf = (a, b) => {
  const [currentKey] = a.nameKeys
  if (currentKey !== '' && currentKey === b.nameKeys[0]) {
    return 'current'
  }
  return a.nameKeys.some((key) => key !== '' && b.nameKeys.includes(key))
    ? 'former'
    : null
}

/**
 * @param {string} key
 * @param {string} other
 */
const bothHeldAndAgree = (key, other) => key !== '' && key === other

/**
 * @param {string} key
 * @param {string} other
 */
const bothHeldAndDiffer = (key, other) =>
  key !== '' && other !== '' && key !== other

/**
 * @param {boolean} differs
 * @param {Difference} difference
 * @returns {Difference[]}
 */
const differenceWhere = (differs, difference) => (differs ? [difference] : [])

/**
 * What stops a re-ex site and a registration service site being the same
 * site, how they share a name, and how many fields both hold and agree on. They must both hold the name and the
 * country, and agree on them. A former name is weaker evidence, so a pair under
 * one also needs address line 1 or the town held on both and agreeing. The
 * registration service often leaves address fields blank, so any other field
 * tells them apart only when both hold it.
 *
 * @param {Comparable} a
 * @param {Comparable} b
 * @returns {{ sharedName: 'current' | 'former' | null, differences: Difference[], agreeingFields: number }}
 */
export const comparisonOf = (a, b) => {
  const sharedName = sharedNameOf(a, b)
  const corroborated =
    sharedName !== 'former' ||
    bothHeldAndAgree(a.line1Key, b.line1Key) ||
    bothHeldAndAgree(a.townKey, b.townKey)
  const differences = [
    ...differenceWhere(sharedName === null, 'overseasReprocessorName'),
    ...differenceWhere(
      !bothHeldAndAgree(a.countryKey, b.countryKey),
      'destinationCountry'
    ),
    ...fieldsComparedWhenBothHeld.filter((_, field) =>
      bothHeldAndDiffer(
        a.keysComparedWhenBothHeld[field],
        b.keysComparedWhenBothHeld[field]
      )
    ),
    ...differenceWhere(!corroborated, 'formerNameOnly')
  ]
  const agreeingFields = [
    sharedName !== null,
    bothHeldAndAgree(a.countryKey, b.countryKey),
    ...a.keysComparedWhenBothHeld.map((key, field) =>
      bothHeldAndAgree(key, b.keysComparedWhenBothHeld[field])
    )
  ].filter(Boolean).length
  return { sharedName, differences, agreeingFields }
}

/**
 * Whether a re-ex site and a registration service site are the same site,
 * and how they share a name.
 *
 * @param {Comparable} a
 * @param {Comparable} b
 * @returns {'current' | 'former' | null}
 */
export const sameSiteUnder = (a, b) => {
  const { sharedName, differences } = comparisonOf(a, b)
  return differences.length ? null : sharedName
}

/**
 * @param {Comparable} a
 * @param {Comparable} b
 */
export const isSameSite = (a, b) => sameSiteUnder(a, b) !== null

/**
 * @param {Difference} difference
 * @returns {difference is FieldComparedWhenBothHeld}
 */
export const isFieldComparedWhenBothHeld = (difference) =>
  fieldsComparedWhenBothHeld.some((field) => field === difference)

/**
 * Whether two sites would be the same site but for fields both hold that
 * differ, so only their address or packaging waste category tells them apart.
 *
 * @param {Comparable} a
 * @param {Comparable} b
 */
export const differsOnlyOnFieldsBothHold = (a, b) =>
  comparisonOf(a, b).differences.every(isFieldComparedWhenBothHeld)

/**
 * Whether two sites have held a number in common on any application. A site
 * with no number shares none.
 *
 * @param {KeyedSite<unknown>} a
 * @param {KeyedSite<unknown>} b
 */
export const sharesNumber = (a, b) =>
  a.numbers.some((number) => b.numbers.includes(number))

/** @type {[NearMatchReason, (a: KeyedSite<unknown>, b: KeyedSite<unknown>) => boolean][]} */
export const nearMatchTests = [
  ['noConflictingDetails', (a, b) => sameSiteUnder(a.key, b.key) === 'current'],
  [
    'noConflictingDetailsUnderFormerName',
    (a, b) => sameSiteUnder(a.key, b.key) === 'former'
  ],
  ['sameName', (a, b) => sharedNameOf(a.key, b.key) === 'current'],
  ['sameFormerName', (a, b) => sharedNameOf(a.key, b.key) === 'former'],
  [
    'sameAddressLine1',
    (a, b) => bothHeldAndAgree(a.key.line1Key, b.key.line1Key)
  ],
  ['sameOrsId', sharesNumber]
]
