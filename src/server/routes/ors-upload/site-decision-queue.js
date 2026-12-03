import { orsUploadRoutes } from './constants.js'
import { matchOverseasSites } from './kept-site-matches.js'
import { flagLookup, registrationOf } from './site-match-decisions.js'

/**
 * @import { InvestigationFlag } from './site-match-decisions.js'
 * @import { OverseasSiteRow } from './overseas-sites-csv.js'
 * @import { RegistrationServiceSiteRow } from './controller.registration-service-download.js'
 * @import { OverseasSiteMatches, RegistrationServiceSite, SitePair } from './overseas-site-matching.js'
 * @import { Candidate } from './site-candidates.js'
 * @import { SiteMatchDecision } from './site-match-decisions.js'
 */

/**
 * Why a person should check the site, as the matching page marks it.
 * @typedef {'severalCandidates' | 'severalOrsIds' | 'formerName'} Check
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
 *   flag: InvestigationFlag | undefined,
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
 * Why a person should check a pair.
 *
 * @param {SitePair} pair
 */
export const checksOfPair = (pair) => [
  ...checkWhere(pair.severalCandidates, 'severalCandidates'),
  ...checkWhere(pair.registrationService.severalNumbers, 'severalOrsIds'),
  ...checkWhere(pair.formerName, 'formerName')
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
 * The address of a 2026 site's page on "Decide overseas site matches".
 *
 * @param {Pick<OverseasSiteRow, 'registrationNumber' | 'orsId'>} site
 */
export const decideAddressOf = ({ registrationNumber, orsId }) =>
  orsUploadRoutes.decideSite
    .replace(
      '{registrationNumber}',
      encodeURIComponent(String(registrationNumber))
    )
    .replace('{orsId}', encodeURIComponent(String(orsId)))

/**
 * Every 2026 site a person can decide among the matched sites, in the order
 * they are asked about: flagged sites last, then by registration number and
 * ORS ID. A site needs a person when the matching page pairs it with a Check
 * mark and no decision pairs it, when it is in re-ex only, or when it is
 * flagged for investigation. A site with no ORS ID is left out, since a
 * decision is recorded against its ORS ID, and so is a site in a registration
 * the registration service holds no sites for.
 *
 * @param {OverseasSiteMatches} matches - the 2026 sites, matched
 * @param {SiteMatchDecision[]} decisions - every person's decision
 * @param {InvestigationFlag[]} [flags] - every flagged site
 * @returns {SiteToDecide[]}
 */
export const decidableSitesOf = (matches, decisions, flags = []) => {
  const flagOf = flagLookup(flags)
  const decisionsBySite = new Map(
    decisions.map((decision) => [
      `${registrationOf({
        orgId: decision.organisationNumber,
        registrationNumber: decision.registrationNumber
      })}#${decision.orsId}`,
      decision
    ])
  )
  /** @param {OverseasSiteRow} site */
  const decisionOf = (site) =>
    decisionsBySite.get(`${registrationOf(site)}#${site.orsId}`)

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
      const flag = flagOf(site)
      return detailsOfSite && site.orsId
        ? [
            {
              site,
              ...detailsOfSite,
              needsPerson: detailsOfSite.needsPerson || flag !== undefined,
              decision: decisionOf(site),
              flag,
              candidates
            }
          ]
        : []
    })
    .sort(
      (a, b) =>
        Number(a.flag !== undefined) - Number(b.flag !== undefined) ||
        byRegistrationThenOrsId(a, b)
    )
}

/**
 * Every 2026 site a person can decide, in the order they are asked about.
 *
 * @param {OverseasSiteRow[]} reExRows - the 2026 sites
 * @param {RegistrationServiceSiteRow[]} registrationServiceRows
 * @param {SiteMatchDecision[]} decisions - every person's decision
 * @param {InvestigationFlag[]} [flags] - every flagged site
 */
export const decidableSites = (
  reExRows,
  registrationServiceRows,
  decisions,
  flags = []
) =>
  decidableSitesOf(
    matchOverseasSites(reExRows, registrationServiceRows, decisions),
    decisions,
    flags
  )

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
