import { isNil } from '#server/common/helpers/is-nil.js'

/**
 * @import { OverseasSiteRow } from './overseas-sites-csv.js'
 * @import { RegistrationServiceSiteRow } from './controller.registration-service-download.js'
 * @import { RegistrationServiceSite, SiteApplication } from './overseas-site-matching.js'
 */

/** The year of the overseas sites a person decides on. */
export const yearOfDecidedSites = '2026'

/**
 * A site's details as the person who decided saw them. A value they saw
 * blank is absent.
 * @typedef {{
 *   name: string,
 *   packagingWasteCategory: string,
 *   address: {
 *     line1?: string,
 *     line2?: string,
 *     townOrCity?: string,
 *     stateOrRegion?: string,
 *     postcode?: string,
 *     country?: string
 *   }
 * }} SiteAsSeen
 */

/**
 * A registration service copy of a site as the person saw it. The
 * registration service has no application id, so a copy is named by its year,
 * its application reference where it has one, and its site id.
 * @typedef {SiteAsSeen & {
 *   year: number,
 *   applicationReference?: string,
 *   siteId: number,
 *   orsId?: string
 * }} CopyAsSeen
 */

/**
 * A person's decision of which registration service copies a 2026 overseas
 * site is, as the backend's overseas site match decisions list gives it. No
 * copies means the site has no counterpart.
 * @typedef {{
 *   organisationNumber: string,
 *   registrationNumber: string,
 *   orsId: string,
 *   site: SiteAsSeen,
 *   counterpart: CopyAsSeen[],
 *   reason?: string,
 *   decidedBy: { id: string, email: string, name?: string },
 *   decidedAt: string
 * }} SiteMatchDecision
 */

/**
 * A decision that still holds, with the registration service rows of the
 * copies it chose, in the order it lists them.
 * @typedef {{
 *   decision: SiteMatchDecision,
 *   copies: RegistrationServiceSiteRow[]
 * }} CurrentDecision
 */

/**
 * The 2026 sites whose decisions hold, and those whose decisions have gone
 * stale and so need a person again. A stale decision is contested when it
 * would hold but for another decision choosing one of the same copies.
 * @typedef {{
 *   current: Map<OverseasSiteRow, CurrentDecision>,
 *   stale: Set<OverseasSiteRow>,
 *   contested: Map<OverseasSiteRow, CurrentDecision>
 * }} JudgedDecisions
 */

/**
 * A detail of a site that a decision records.
 * @typedef {'overseasReprocessorName'
 *   | 'packagingWasteCategory'
 *   | 'addressLine1'
 *   | 'addressLine2'
 *   | 'cityOrTown'
 *   | 'stateProvinceOrRegion'
 *   | 'postcode'
 *   | 'destinationCountry'
 * } SiteField
 */

/** @typedef {keyof SiteAsSeen['address']} AddressField */

const addressSiteFields = /** @type {const} */ ([
  'addressLine1',
  'addressLine2',
  'cityOrTown',
  'stateProvinceOrRegion',
  'postcode',
  'destinationCountry'
])

/** @typedef {typeof addressSiteFields[number]} AddressSiteField */

/** @type {Record<AddressSiteField, AddressField>} */
const addressFields = {
  addressLine1: 'line1',
  addressLine2: 'line2',
  cityOrTown: 'townOrCity',
  stateProvinceOrRegion: 'stateOrRegion',
  postcode: 'postcode',
  destinationCountry: 'country'
}

/** @type {SiteField[]} */
const siteFields = [
  'overseasReprocessorName',
  'packagingWasteCategory',
  ...addressSiteFields
]

/**
 * @param {SiteAsSeen} seen
 * @param {SiteField} field
 */
const seenValueOf = (seen, field) => {
  if (field === 'overseasReprocessorName') {
    return seen.name
  }
  if (field === 'packagingWasteCategory') {
    return seen.packagingWasteCategory
  }
  return seen.address[addressFields[field]]
}

/** @param {string | null | undefined} value */
const heldValue = (value) => (isNil(value) || value === '' ? null : value)

/**
 * The details of a site that differ from what the person saw, a blank value
 * the same as one not held.
 *
 * @param {OverseasSiteRow} row
 * @param {SiteAsSeen} seen
 * @returns {SiteField[]}
 */
const changedFieldsOf = (row, seen) =>
  siteFields.filter(
    (field) => heldValue(row[field]) !== heldValue(seenValueOf(seen, field))
  )

/**
 * @param {RegistrationServiceSiteRow} row
 * @param {CopyAsSeen} seen
 * @returns {(SiteField | 'orsId')[]}
 */
const changedFieldsOfCopy = (row, seen) => [
  ...changedFieldsOf(row, seen),
  ...(heldValue(row.orsId) === heldValue(seen.orsId)
    ? []
    : /** @type {const} */ (['orsId']))
]

/**
 * @param {OverseasSiteRow} row
 * @param {SiteAsSeen} seen
 */
const siteIsAsSeen = (row, seen) => changedFieldsOf(row, seen).length === 0

/**
 * @param {RegistrationServiceSiteRow} row
 * @param {CopyAsSeen} seen
 */
const copyIsAsSeen = (row, seen) => changedFieldsOfCopy(row, seen).length === 0

/**
 * A site's details as a decision records them, leaving out each blank, so a
 * decision made on a site is judged against the details as they were.
 *
 * @param {OverseasSiteRow} row
 * @returns {SiteAsSeen}
 */
export const siteAsSeen = (row) => ({
  name: row.overseasReprocessorName ?? '',
  packagingWasteCategory: row.packagingWasteCategory ?? '',
  address: Object.fromEntries(
    addressSiteFields.flatMap((field) => {
      const value = heldValue(row[field])
      return value === null ? [] : [[addressFields[field], value]]
    })
  )
})

/**
 * A registration service copy as a decision records it, named by its
 * application.
 *
 * @param {RegistrationServiceSiteRow} row
 * @returns {CopyAsSeen}
 */
export const copyAsSeen = (row) => {
  const applicationReference = heldValue(row.applicationReference)
  const orsId = heldValue(row.orsId)
  return {
    ...siteAsSeen(row),
    year: row.year,
    ...(applicationReference === null ? {} : { applicationReference }),
    siteId: row.siteId,
    ...(orsId === null ? {} : { orsId })
  }
}

/**
 * The registration a 2026 site or a registration service copy belongs to.
 *
 * @param {{ orgId?: number | string | null, registrationNumber?: string | null }} site
 */
export const registrationOf = ({ orgId, registrationNumber }) =>
  `${orgId}|${registrationNumber}`

/** @param {SiteMatchDecision} decision */
const registrationOfDecision = ({ organisationNumber, registrationNumber }) =>
  registrationOf({ orgId: organisationNumber, registrationNumber })

/**
 * Whether a registration service copy is the one a decision names.
 *
 * @param {Pick<SiteApplication, 'year' | 'siteId' | 'applicationReference'>} row - a registration service copy
 * @param {CopyAsSeen} seen
 */
export const isCopyNamed = (row, seen) =>
  row.year === seen.year &&
  row.siteId === seen.siteId &&
  heldValue(row.applicationReference) === heldValue(seen.applicationReference)

/**
 * The rows of the copies a decision chose, or null when any of them is gone
 * from the registration or differs from what the person saw.
 *
 * @param {SiteMatchDecision} decision
 * @param {RegistrationServiceSiteRow[]} registrationServiceRows
 */
const copiesAsSeen = (decision, registrationServiceRows) => {
  const inRegistration = rowsInRegistrationOf(decision, registrationServiceRows)
  const copies = decision.counterpart.map((seen) => {
    const row = inRegistration.find((candidate) => isCopyNamed(candidate, seen))
    return row && copyIsAsSeen(row, seen) ? row : null
  })
  return copies.every((row) => row !== null) ? copies : null
}

/**
 * The registration service rows in the decision's registration.
 *
 * @param {SiteMatchDecision} decision
 * @param {RegistrationServiceSiteRow[]} registrationServiceRows
 */
const rowsInRegistrationOf = (decision, registrationServiceRows) =>
  registrationServiceRows.filter(
    (row) => registrationOf(row) === registrationOfDecision(decision)
  )

/**
 * What has changed since a person decided: the details of the 2026 site, and
 * of each copy they chose, that differ from what they saw, and the copies the
 * registration no longer holds.
 *
 * @param {SiteMatchDecision} decision
 * @param {OverseasSiteRow} reExRow - the decision's 2026 site
 * @param {RegistrationServiceSiteRow[]} registrationServiceRows
 * @returns {{ site: SiteField[], copies: { seen: CopyAsSeen, changed: (SiteField | 'orsId')[] }[], gone: CopyAsSeen[] }}
 */
export const changesSinceDecision = (
  decision,
  reExRow,
  registrationServiceRows
) => {
  const inRegistration = rowsInRegistrationOf(decision, registrationServiceRows)
  const found = decision.counterpart.map((seen) => ({
    seen,
    row: inRegistration.find((candidate) => isCopyNamed(candidate, seen))
  }))
  return {
    site: changedFieldsOf(reExRow, decision.site),
    copies: found.flatMap(({ seen, row }) =>
      row ? [{ seen, changed: changedFieldsOfCopy(row, seen) }] : []
    ),
    gone: found.filter(({ row }) => !row).map(({ seen }) => seen)
  }
}

/**
 * Whether a registration service site the decision chose a copy of has a copy
 * the decision does not name, such as one on a later application.
 *
 * @param {SiteMatchDecision} decision
 * @param {RegistrationServiceSite[]} registrationServiceSites
 */
const leavesOutACopy = (decision, registrationServiceSites) => {
  /** @param {SiteApplication} application */
  const isNamed = (application) =>
    decision.counterpart.some((seen) => isCopyNamed(application, seen))
  return registrationServiceSites.some(
    (site) =>
      registrationOf(site) === registrationOfDecision(decision) &&
      site.applications.some(isNamed) &&
      !site.applications.every(isNamed)
  )
}

/**
 * Whether a decision names exactly one 2026 site, as the person saw it.
 *
 * @param {OverseasSiteRow[]} sites - the 2026 sites the decision names
 * @param {SiteMatchDecision} decision
 */
const isOneSiteAsSeen = (sites, decision) =>
  sites.length === 1 && siteIsAsSeen(sites[0], decision.site)

/**
 * The registration service sites that the rows on usable applications form
 * together with the given rows, such as copies a person chose on an
 * application since replaced.
 * @callback SitesFormedWith
 * @param {RegistrationServiceSiteRow[]} chosenRows
 * @returns {RegistrationServiceSite[]}
 */

/**
 * Judges each decision against both sides as they are now. A decision holds
 * while its 2026 site and each chosen copy are as the person saw them, it
 * names every copy of each site it chose, and no other decision that holds
 * chose one of its copies. Otherwise it is stale, and its site needs a person
 * again. A decision whose 2026 site is gone is about nothing on the page, so
 * it is neither.
 *
 * @param {SiteMatchDecision[]} decisions
 * @param {OverseasSiteRow[]} reExRows - the 2026 sites
 * @param {RegistrationServiceSiteRow[]} registrationServiceRows - one row per site on each application
 * @param {SitesFormedWith} sitesFormedWith
 * @returns {JudgedDecisions}
 */
export const judgeDecisions = (
  decisions,
  reExRows,
  registrationServiceRows,
  sitesFormedWith
) => {
  /** @type {JudgedDecisions} */
  const judged = { current: new Map(), stale: new Set(), contested: new Map() }
  /** @type {Map<RegistrationServiceSiteRow, OverseasSiteRow[]>} */
  const choosersOfCopy = new Map()
  /** @param {OverseasSiteRow} site */
  const goStale = (site) => {
    judged.current.delete(site)
    judged.stale.add(site)
  }

  for (const decision of decisions) {
    const sites = reExRows.filter(
      (row) =>
        registrationOf(row) === registrationOfDecision(decision) &&
        row.orsId === decision.orsId
    )
    const [site] = sites
    const copies = copiesAsSeen(decision, registrationServiceRows)
    if (!copies || !isOneSiteAsSeen(sites, decision)) {
      sites.forEach(goStale)
      continue
    }
    judged.current.set(site, { decision, copies })
    for (const copy of copies) {
      choosersOfCopy.set(copy, [...(choosersOfCopy.get(copy) ?? []), site])
    }
  }

  const asSeen = new Map(judged.current)
  for (const choosers of choosersOfCopy.values()) {
    if (choosers.length > 1) {
      choosers.forEach(goStale)
    }
  }

  const registrationServiceSites = sitesFormedWith([...choosersOfCopy.keys()])
  for (const [site, held] of asSeen) {
    if (leavesOutACopy(held.decision, registrationServiceSites)) {
      goStale(site)
    } else if (!judged.current.has(site)) {
      judged.contested.set(site, held)
    }
  }
  return judged
}
