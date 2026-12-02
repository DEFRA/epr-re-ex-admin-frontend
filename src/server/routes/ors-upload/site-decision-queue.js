import { matchOverseasSites } from './overseas-site-matching.js'
import { registrationOf } from './site-match-decisions.js'

/**
 * @import { OverseasSiteRow } from './overseas-sites-csv.js'
 * @import { RegistrationServiceSiteRow } from './controller.registration-service-download.js'
 * @import { Candidate, RegistrationServiceSite, SitePair } from './overseas-site-matching.js'
 * @import { SiteMatchDecision } from './site-match-decisions.js'
 * @import { FieldComparedWhenBothHeld } from './site-comparison.js'
 */

/**
 * Why a person should check the site, as the matching page marks it.
 * @typedef {'severalCandidates'
 *   | 'severalOrsIds'
 *   | 'formerName'
 *   | 'addressDiffers'
 *   | 'categoryDiffers'
 *   | 'addressAndCategoryDiffer'
 * } Check
 */

/**
 * A 2026 site as a person decides it: the registration service site it is
 * paired with, if any, why it needs checking, the registration service site
 * that keeps its ORS ID while it has no pair, the person's decision about it,
 * if any, whether it needs a person, and every registration service site in
 * its registration as a candidate, most likely first.
 * @typedef {{
 *   site: OverseasSiteRow,
 *   pairedWith: RegistrationServiceSite | null,
 *   checks: Check[],
 *   numberAlsoHeldBy: RegistrationServiceSite | null,
 *   decision: SiteMatchDecision | undefined,
 *   needsPerson: boolean,
 *   candidates: Candidate[]
 * }} SiteToDecide
 */

/**
 * @param {boolean} applies
 * @param {Check} check
 * @returns {Check[]}
 */
const checkWhere = (applies, check) => (applies ? [check] : [])

/**
 * Which kind of field differs in a pair: the address, the packaging waste
 * category, or both.
 *
 * @param {FieldComparedWhenBothHeld[]} differences
 * @returns {Check[]}
 */
const differsChecks = (differences) => {
  const category = differences.includes('packagingWasteCategory')
  const address = differences.some(
    (difference) => difference !== 'packagingWasteCategory'
  )
  if (address && category) {
    return ['addressAndCategoryDiffer']
  }
  if (category) {
    return ['categoryDiffers']
  }
  return address ? ['addressDiffers'] : []
}

/**
 * Why a person should check a pair.
 *
 * @param {SitePair} pair
 */
export const checksOfPair = (pair) => [
  ...checkWhere(pair.severalCandidates, 'severalCandidates'),
  ...checkWhere(pair.registrationService.severalNumbers, 'severalOrsIds'),
  ...checkWhere(pair.formerName, 'formerName'),
  ...differsChecks(pair.differences)
]

/**
 * @param {SiteToDecide} a
 * @param {SiteToDecide} b
 */
const byRegistrationThenOrsId = (a, b) =>
  String(a.site.registrationNumber).localeCompare(
    String(b.site.registrationNumber)
  ) || String(a.site.orsId).localeCompare(String(b.site.orsId))

/**
 * Every 2026 site a person can decide, in the order they are asked about, by
 * registration number and ORS ID. A site needs a person when the matching page
 * pairs it with a Check mark and no decision pairs it, or when it is in re-ex
 * only. A site with
 * no ORS ID is left out, since a decision is recorded against its ORS ID, and
 * so is a site in a registration the registration service holds no sites for.
 *
 * @param {OverseasSiteRow[]} reExRows - the 2026 sites
 * @param {RegistrationServiceSiteRow[]} registrationServiceRows
 * @param {SiteMatchDecision[]} decisions - every person's decision
 * @returns {SiteToDecide[]}
 */
export const decidableSites = (
  reExRows,
  registrationServiceRows,
  decisions
) => {
  const matches = matchOverseasSites(
    reExRows,
    registrationServiceRows,
    decisions
  )

  /** @param {OverseasSiteRow} site */
  const decisionOf = (site) =>
    decisions.find(
      (decision) =>
        registrationOf({
          orgId: decision.organisationNumber,
          registrationNumber: decision.registrationNumber
        }) === registrationOf(site) && decision.orsId === site.orsId
    )

  /** @type {Map<OverseasSiteRow, Pick<SiteToDecide, 'pairedWith' | 'checks' | 'numberAlsoHeldBy' | 'needsPerson'>>} */
  const details = new Map()
  for (const pair of [...matches.sameNumber, ...matches.differentNumber]) {
    const checks = pair.decision ? [] : checksOfPair(pair)
    details.set(pair.reEx, {
      pairedWith: pair.registrationService,
      checks,
      numberAlsoHeldBy: null,
      needsPerson: checks.length > 0
    })
  }
  for (const { site, numberAlsoHeldBy } of matches.reExOnly) {
    details.set(site, {
      pairedWith: null,
      checks: [],
      numberAlsoHeldBy,
      needsPerson: true
    })
  }
  for (const { site, numberAlsoHeldBy } of matches.noCounterpart) {
    details.set(site, {
      pairedWith: null,
      checks: [],
      numberAlsoHeldBy,
      needsPerson: false
    })
  }

  return [...matches.candidates]
    .flatMap(([site, candidates]) => {
      const detailsOfSite = details.get(site)
      return detailsOfSite && site.orsId
        ? [{ site, ...detailsOfSite, decision: decisionOf(site), candidates }]
        : []
    })
    .sort(byRegistrationThenOrsId)
}

/**
 * The 2026 sites a person must decide, in the order they are asked about.
 *
 * @param {OverseasSiteRow[]} reExRows - the 2026 sites
 * @param {RegistrationServiceSiteRow[]} registrationServiceRows
 * @param {SiteMatchDecision[]} decisions - every person's decision
 */
export const sitesToDecide = (reExRows, registrationServiceRows, decisions) =>
  decidableSites(reExRows, registrationServiceRows, decisions).filter(
    ({ needsPerson }) => needsPerson
  )
