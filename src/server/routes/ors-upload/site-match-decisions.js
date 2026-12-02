import { isNil } from '#server/common/helpers/is-nil.js'

/**
 * @import { OverseasSiteRow } from './overseas-sites-csv.js'
 * @import { RegistrationServiceSiteRow } from './controller.registration-service-download.js'
 * @import { RegistrationServiceSite, SiteApplication } from './overseas-site-matching.js'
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
 * A decision that still holds, with the registration service rows of the
 * copies it chose, in the order it lists them.
 * @typedef {{
 *   decision: SiteMatchDecision,
 *   copies: RegistrationServiceSiteRow[]
 * }} CurrentDecision
 */

/**
 * The 2026 sites whose decisions hold, and those whose decisions have gone
 * stale and so need a person again.
 * @typedef {{
 *   current: Map<OverseasSiteRow, CurrentDecision>,
 *   stale: Set<OverseasSiteRow>
 * }} JudgedDecisions
 */

/** @param {string | null | undefined} value */
const heldValue = (value) => (isNil(value) || value === '' ? null : value)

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
const isCopyNamed = (row, chosen) =>
  row.year === chosen.year &&
  row.siteId === chosen.siteId &&
  heldValue(row.applicationReference) === heldValue(chosen.applicationReference)

/**
 * The rows of the copies a decision chose, or null when any of them is gone
 * from the registration.
 *
 * @param {SiteMatchDecision} decision
 * @param {RegistrationServiceSiteRow[]} registrationServiceRows
 */
const chosenCopies = (decision, registrationServiceRows) => {
  const inRegistration = registrationServiceRows.filter(
    (row) => registrationOf(row) === registrationOfDecision(decision)
  )
  const copies = decision.counterpart.map(
    (chosen) =>
      inRegistration.find((candidate) => isCopyNamed(candidate, chosen)) ?? null
  )
  return copies.every((row) => row !== null) ? copies : null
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
    decision.counterpart.some((chosen) => isCopyNamed(application, chosen))
  return registrationServiceSites.some(
    (site) =>
      registrationOf(site) === registrationOfDecision(decision) &&
      site.applications.some(isNamed) &&
      !site.applications.every(isNamed)
  )
}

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
 * while it names one 2026 site, each copy it chose is still there, it names
 * every copy of each site it chose, and no other decision that holds chose
 * one of its copies. Otherwise it is stale, and its site needs a person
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
  const judged = { current: new Map(), stale: new Set() }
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
    const copies = chosenCopies(decision, registrationServiceRows)
    if (!copies || sites.length !== 1) {
      sites.forEach(goStale)
      continue
    }
    judged.current.set(site, { decision, copies })
    for (const copy of copies) {
      choosersOfCopy.set(copy, [...(choosersOfCopy.get(copy) ?? []), site])
    }
  }

  for (const choosers of choosersOfCopy.values()) {
    if (choosers.length > 1) {
      choosers.forEach(goStale)
    }
  }

  const registrationServiceSites = sitesFormedWith([...choosersOfCopy.keys()])
  for (const [site, { decision }] of judged.current) {
    if (leavesOutACopy(decision, registrationServiceSites)) {
      goStale(site)
    }
  }
  return judged
}
