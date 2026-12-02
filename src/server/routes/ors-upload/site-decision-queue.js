import { matchOverseasSites } from './overseas-site-matching.js'
import { registrationOf } from './site-match-decisions.js'

/**
 * @import { OverseasSiteRow } from './overseas-sites-csv.js'
 * @import { RegistrationServiceSiteRow } from './controller.registration-service-download.js'
 * @import { Candidate, RegistrationServiceSite, SitePair } from './overseas-site-matching.js'
 * @import { SiteMatchDecision } from './site-match-decisions.js'
 */

/**
 * Why a person should check the site, as the matching page marks it.
 * @typedef {'decisionOutOfDate' | 'severalCandidates' | 'severalOrsIds' | 'formerName'} Check
 */

/**
 * A 2026 site a person must decide: the registration service site it is
 * paired with, if any, why it needs checking, the registration service site
 * that keeps its ORS ID while it is in re-ex only, the decision that has gone
 * stale, if any, and every registration service site in its registration as a
 * candidate, most likely first.
 * @typedef {{
 *   site: OverseasSiteRow,
 *   pairedWith: RegistrationServiceSite | null,
 *   checks: Check[],
 *   numberAlsoHeldBy: RegistrationServiceSite | null,
 *   staleDecision: SiteMatchDecision | undefined,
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
 * Why a person should check a pair.
 *
 * @param {SitePair} pair
 */
export const checksOfPair = (pair) => [
  ...checkWhere(pair.decisionOutOfDate, 'decisionOutOfDate'),
  ...checkWhere(pair.severalCandidates, 'severalCandidates'),
  ...checkWhere(pair.registrationService.severalNumbers, 'severalOrsIds'),
  ...checkWhere(pair.formerName, 'formerName')
]

/**
 * @param {SiteToDecide} a
 * @param {SiteToDecide} b
 */
const staleFirstThenByKey = (a, b) =>
  Number(a.staleDecision === undefined) -
    Number(b.staleDecision === undefined) ||
  String(a.site.registrationNumber).localeCompare(
    String(b.site.registrationNumber)
  ) ||
  String(a.site.orsId).localeCompare(String(b.site.orsId))

/**
 * The 2026 sites a person must decide, in the order they are asked about:
 * those whose decision has gone stale first, then by registration number and
 * ORS ID. A site needs a person when the matching page pairs it with a Check
 * mark, or when it is in re-ex only. A site with no ORS ID is left out, since
 * a decision is recorded against its ORS ID.
 *
 * @param {OverseasSiteRow[]} reExRows - the 2026 sites
 * @param {RegistrationServiceSiteRow[]} registrationServiceRows
 * @param {SiteMatchDecision[]} decisions - every person's decision
 * @returns {SiteToDecide[]}
 */
export const sitesToDecide = (reExRows, registrationServiceRows, decisions) => {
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

  /** @type {Map<OverseasSiteRow, Pick<SiteToDecide, 'pairedWith' | 'checks' | 'numberAlsoHeldBy'>>} */
  const needingPerson = new Map()
  for (const pair of [...matches.sameNumber, ...matches.differentNumber]) {
    const checks = checksOfPair(pair)
    if (checks.length) {
      needingPerson.set(pair.reEx, {
        pairedWith: pair.registrationService,
        checks,
        numberAlsoHeldBy: null
      })
    }
  }
  for (const {
    site,
    numberAlsoHeldBy,
    decisionOutOfDate
  } of matches.reExOnly) {
    needingPerson.set(site, {
      pairedWith: null,
      checks: checkWhere(decisionOutOfDate, 'decisionOutOfDate'),
      numberAlsoHeldBy
    })
  }

  return [...matches.candidates]
    .flatMap(([site, candidates]) => {
      const details = needingPerson.get(site)
      return details && site.orsId
        ? [
            {
              site,
              ...details,
              staleDecision: details.checks.includes('decisionOutOfDate')
                ? decisionOf(site)
                : undefined,
              candidates
            }
          ]
        : []
    })
    .sort(staleFirstThenByKey)
}
