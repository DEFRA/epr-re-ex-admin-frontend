import { isNil } from '#server/common/helpers/is-nil.js'

/**
 * @import { OverseasSiteRow } from '#server/routes/ors-upload/overseas-sites-csv.js'
 * @import { RegistrationServiceSiteRow } from './controller.registration-service-download.js'
 * @import { SiteApplication } from './overseas-site-matching.js'
 */

/** The year of the overseas sites a person decides on. */
export const yearOfDecidedSites = '2026'

/**
 * A registration service copy of a site that a person chose. The
 * registration service has no application id, so a copy is named by its year,
 * its application reference where it has one, and its site id.
 * @typedef {{
 *   year: number,
 *   applicationReference?: string,
 *   siteId: number
 * }} ChosenCopy
 */

/**
 * A person's decision of which registration service copies a 2026 overseas
 * site is, as the backend's overseas site match decisions list gives it. No
 * copies means the site has no counterpart.
 * @typedef {{
 *   organisationNumber: string,
 *   registrationNumber: string,
 *   orsId: string,
 *   counterpart: ChosenCopy[],
 *   reason?: string,
 *   decidedBy: { id: string, email: string, name?: string },
 *   decidedAt: string
 * }} SiteMatchDecision
 */

/**
 * A decision not made yet: the site needs investigating, and the reason says
 * what.
 * @typedef {Omit<SiteMatchDecision, 'counterpart'> & { counterpart: null }} InvestigationFlag
 */

/** @typedef {SiteMatchDecision | InvestigationFlag} RecordedDecision */

/**
 * Splits what the backend records into decisions and investigation flags.
 *
 * @param {RecordedDecision[]} recorded
 */
export const decisionsAndFlagsOf = (recorded) => ({
  decisions: recorded.filter(
    /** @returns {decision is SiteMatchDecision} */
    (decision) => decision.counterpart !== null
  ),
  flags: recorded.filter(
    /** @returns {decision is InvestigationFlag} */
    (decision) => decision.counterpart === null
  )
})

/**
 * Finds the investigation flag on a 2026 site, if it has one.
 *
 * @param {InvestigationFlag[]} flags
 * @returns {(site: OverseasSiteRow) => InvestigationFlag | undefined}
 */
export const flagLookup = (flags) => {
  const flagsBySite = new Map(
    flags.map((flag) => [
      `${registrationOf({ orgId: flag.organisationNumber, registrationNumber: flag.registrationNumber })}#${flag.orsId}`,
      flag
    ])
  )
  return (site) => flagsBySite.get(`${registrationOf(site)}#${site.orsId}`)
}

/**
 * A registration service copy a decision chose, which no longer exists.
 * @typedef {{ decision: SiteMatchDecision, copy: ChosenCopy }} MissingCopy
 */

/**
 * A decision on a 2026 site, with the registration service rows of the copies
 * it chose, in the order it lists them.
 * @typedef {{
 *   decision: SiteMatchDecision,
 *   copies: RegistrationServiceSiteRow[]
 * }} AppliedDecision
 */

/** @param {string | null | undefined} value */
const heldValue = (value) => (isNil(value) || value === '' ? null : value)

/**
 * The name a decision gives a registration service copy it chose.
 *
 * @param {Pick<RegistrationServiceSiteRow, 'year' | 'applicationReference' | 'siteId'>} row
 * @returns {ChosenCopy}
 */
export const chosenCopyOf = (row) => {
  const applicationReference = heldValue(row.applicationReference)
  return {
    year: row.year,
    ...(applicationReference === null ? {} : { applicationReference }),
    siteId: row.siteId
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
 * A key naming a registration service copy, equal for a row and a decision's
 * chosen copy exactly when the decision names that row.
 *
 * @param {Pick<SiteApplication, 'year' | 'siteId'> & { applicationReference?: string | null }} copy
 */
export const copyKeyOf = ({ year, siteId, applicationReference }) =>
  `${year}|${siteId}|${heldValue(applicationReference)}`

/**
 * A key naming a 2026 site within its registration.
 *
 * @param {string} registration
 * @param {string | null | undefined} orsId
 */
const siteKeyOf = (registration, orsId) => `${registration}#${orsId}`

/**
 * @template T
 * @param {T[]} items
 * @param {(item: T) => string} keyOf
 * @returns {Map<string, T[]>}
 */
const groupBy = (items, keyOf) => {
  /** @type {Map<string, T[]>} */
  const groups = new Map()
  for (const item of items) {
    const key = keyOf(item)
    groups.set(key, [...(groups.get(key) ?? []), item])
  }
  return groups
}

/**
 * Finds, for a decision, its 2026 site and the rows of each copy it chose,
 * looking each up once rather than searching every row.
 *
 * @param {OverseasSiteRow[]} reExRows - the 2026 sites
 * @param {RegistrationServiceSiteRow[]} registrationServiceRows
 */
const decisionLookups = (reExRows, registrationServiceRows) => {
  const reExSites = groupBy(reExRows, (row) =>
    siteKeyOf(registrationOf(row), row.orsId)
  )
  const copies = groupBy(
    registrationServiceRows,
    (row) => `${registrationOf(row)}#${copyKeyOf(row)}`
  )
  return {
    /**
     * The 2026 site a decision is about, if it still exists.
     * @param {SiteMatchDecision} decision
     */
    siteDecidedOn: (decision) =>
      reExSites.get(
        siteKeyOf(registrationOfDecision(decision), decision.orsId)
      )?.[0],
    /**
     * The registration service rows of a copy a decision chose.
     * @param {SiteMatchDecision} decision
     * @param {ChosenCopy} chosen
     */
    rowsOfCopy: (decision, chosen) =>
      copies.get(`${registrationOfDecision(decision)}#${copyKeyOf(chosen)}`) ??
      []
  }
}

/**
 * Applies each decision to its 2026 site, with the registration service rows
 * of the copies it chose. A decision whose 2026 site is gone is about nothing
 * on the page, so it applies to nothing.
 *
 * @param {SiteMatchDecision[]} decisions
 * @param {OverseasSiteRow[]} reExRows - the 2026 sites
 * @param {RegistrationServiceSiteRow[]} registrationServiceRows - one row per site on each application
 * @returns {Map<OverseasSiteRow, AppliedDecision>}
 */
export const applyDecisions = (
  decisions,
  reExRows,
  registrationServiceRows
) => {
  const { siteDecidedOn, rowsOfCopy } = decisionLookups(
    reExRows,
    registrationServiceRows
  )
  /** @type {Map<OverseasSiteRow, AppliedDecision>} */
  const applied = new Map()
  for (const decision of decisions) {
    const site = siteDecidedOn(decision)
    if (site) {
      const copies = decision.counterpart.flatMap((chosen) =>
        rowsOfCopy(decision, chosen)
      )
      applied.set(site, { decision, copies })
    }
  }
  return applied
}

/**
 * Each registration service copy a decision chose that no longer exists. A
 * decision whose 2026 site is gone applies to nothing, so it has none.
 *
 * @param {SiteMatchDecision[]} decisions
 * @param {OverseasSiteRow[]} reExRows - the 2026 sites
 * @param {RegistrationServiceSiteRow[]} registrationServiceRows - one row per site on each application
 * @returns {MissingCopy[]}
 */
export const missingCopiesOf = (
  decisions,
  reExRows,
  registrationServiceRows
) => {
  const { siteDecidedOn, rowsOfCopy } = decisionLookups(
    reExRows,
    registrationServiceRows
  )
  return decisions
    .filter((decision) => siteDecidedOn(decision))
    .flatMap((decision) =>
      decision.counterpart
        .filter((chosen) => rowsOfCopy(decision, chosen).length === 0)
        .map((copy) => ({ decision, copy }))
    )
}
