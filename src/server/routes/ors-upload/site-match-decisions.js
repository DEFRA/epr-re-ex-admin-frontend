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
    const registration = registrationOfDecision(decision)
    const site = reExRows.find(
      (row) =>
        registrationOf(row) === registration && row.orsId === decision.orsId
    )
    if (site) {
      const inRegistration = registrationServiceRows.filter(
        (row) => registrationOf(row) === registration
      )
      const copies = decision.counterpart.flatMap((chosen) =>
        inRegistration.filter((row) => isCopyNamed(row, chosen))
      )
      applied.set(site, { decision, copies })
    }
  }
  return applied
}
