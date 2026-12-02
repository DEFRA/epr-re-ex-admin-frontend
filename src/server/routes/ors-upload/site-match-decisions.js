import { isNil } from '#server/common/helpers/is-nil.js'

/**
 * @import { OverseasSiteRow } from './overseas-sites-csv.js'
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
 * @param {RegistrationServiceSiteRow} row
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
 * @param {Pick<SiteApplication, 'year' | 'siteId' | 'applicationReference'>} row - a registration service copy
 * @param {ChosenCopy} chosen
 */
export const isCopyNamed = (row, chosen) =>
  row.year === chosen.year &&
  row.siteId === chosen.siteId &&
  heldValue(row.applicationReference) === heldValue(chosen.applicationReference)

/**
 * The 2026 site a decision is about, if it still exists.
 *
 * @param {SiteMatchDecision} decision
 * @param {OverseasSiteRow[]} reExRows - the 2026 sites
 */
const siteDecidedOn = (decision, reExRows) =>
  reExRows.find(
    (row) =>
      registrationOf(row) === registrationOfDecision(decision) &&
      row.orsId === decision.orsId
  )

/**
 * The registration service rows of a copy a decision chose.
 *
 * @param {SiteMatchDecision} decision
 * @param {ChosenCopy} chosen
 * @param {RegistrationServiceSiteRow[]} registrationServiceRows
 */
const rowsOfCopy = (decision, chosen, registrationServiceRows) =>
  registrationServiceRows.filter(
    (row) =>
      registrationOf(row) === registrationOfDecision(decision) &&
      isCopyNamed(row, chosen)
  )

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
  /** @type {Map<OverseasSiteRow, AppliedDecision>} */
  const applied = new Map()
  for (const decision of decisions) {
    const site = siteDecidedOn(decision, reExRows)
    if (site) {
      const copies = decision.counterpart.flatMap((chosen) =>
        rowsOfCopy(decision, chosen, registrationServiceRows)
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
export const missingCopiesOf = (decisions, reExRows, registrationServiceRows) =>
  decisions
    .filter((decision) => siteDecidedOn(decision, reExRows))
    .flatMap((decision) =>
      decision.counterpart
        .filter(
          (chosen) =>
            rowsOfCopy(decision, chosen, registrationServiceRows).length === 0
        )
        .map((copy) => ({ decision, copy }))
    )
