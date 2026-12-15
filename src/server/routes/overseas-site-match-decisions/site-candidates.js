import {
  comparisonOf,
  nearMatchTests,
  sharedNameOf,
  sharesNumber
} from './site-comparison.js'
import { metresBetween, pointOf } from './site-map-link.js'

/**
 * @import { OverseasSiteRow } from '#server/routes/ors-upload/overseas-sites-csv.js'
 * @import { RegistrationServiceSite } from './overseas-site-matching.js'
 * @import { Difference, KeyedSite, NearMatchReason } from './site-comparison.js'
 */

/**
 * The 2026 site a registration service site is paired with, and whether a
 * person's decision or the automatic rules paired them.
 * @typedef {{ site: OverseasSiteRow, by: 'decision' | 'rules' }} Pairing
 */

/**
 * A registration service site in a 2026 site's registration that a person
 * could decide is that site: what it shares with it, if anything, what stops
 * the two being the same site, how many fields both hold and agree on, its
 * pairing, if it has one, the 2026 sites whose decisions chose it, and the
 * group it is listed under.
 * @typedef {{
 *   reason: NearMatchReason | null,
 *   site: RegistrationServiceSite,
 *   differences: Difference[],
 *   agreeingFields: number,
 *   pairing: Pairing | null,
 *   chosenBy: OverseasSiteRow[],
 *   group: CandidateGroup
 * }} Candidate
 */

/**
 * What a candidate is listed under: sharing the site's name, then its ORS ID,
 * then lying within 50 km of it, then the rest.
 * @typedef {'sameName' | 'sameOrsId' | 'closeTogether' | 'other'} CandidateGroup
 */

/**
 * How likely a candidate is to be the site, most likely lowest: the candidate
 * already paired with the site, then an unpaired one, then one paired with
 * another site.
 *
 * @param {OverseasSiteRow} site
 * @param {Pairing | null} pairing
 */
const pairingRank = (site, pairing) => {
  if (pairing?.site === site) {
    return 0
  }
  return pairing === null ? 1 : 2
}

/** @param {NearMatchReason | null} reason */
const reasonRank = (reason) => {
  const rank = nearMatchTests.findIndex(([tested]) => tested === reason)
  return rank === -1 ? nearMatchTests.length : rank
}

/** @type {Record<'current' | 'former' | 'none', number>} */
const nameRanks = { current: 0, former: 1, none: 2 }

const nearbyMetres = 50000

/**
 * Sites within 50 km of each other first, then those whose distance cannot be
 * told, then those further apart.
 *
 * @param {OverseasSiteRow} a
 * @param {OverseasSiteRow} b
 */
const distanceRankOf = (a, b) => {
  const pointA = pointOf(a.coordinates)
  const pointB = pointOf(b.coordinates)
  if (!pointA || !pointB) {
    return 1
  }
  return metresBetween(pointA, pointB) <= nearbyMetres ? 0 : 2
}

/**
 * @param {{ nameRank: number, orsIdRank: number, distanceRank: number }} ranks
 * @returns {CandidateGroup}
 */
const groupOf = ({ nameRank, orsIdRank, distanceRank }) => {
  if (nameRank < nameRanks.none) {
    return 'sameName'
  }
  if (orsIdRank === 0) {
    return 'sameOrsId'
  }
  return distanceRank === 0 ? 'closeTogether' : 'other'
}

/**
 * Every registration service site in a 2026 site's registration, most likely
 * first: those sharing its current name, then a former name, then those
 * sharing its ORS ID, then those within 50 km, those with no distance, and
 * those further, then by the strongest thing it shares with the site, by how
 * many fields agree, and by whether it is paired.
 *
 * @param {KeyedSite<OverseasSiteRow>} site
 * @param {KeyedSite<RegistrationServiceSite>[]} registrationServiceSites
 * @param {Map<KeyedSite<RegistrationServiceSite>, Pairing>} pairings - each paired registration service site's pairing
 * @param {(candidate: RegistrationServiceSite) => OverseasSiteRow[]} choosersOf - the 2026 sites whose decisions chose a registration service site
 * @returns {Candidate[]}
 */
export const rankedCandidatesOf = (
  site,
  registrationServiceSites,
  pairings,
  choosersOf
) =>
  registrationServiceSites
    .map((other) => {
      const found = nearMatchTests.find(([, test]) => test(site, other))
      const { differences, agreeingFields } = comparisonOf(site.key, other.key)
      const ranks = {
        nameRank: nameRanks[sharedNameOf(site.key, other.key) ?? 'none'],
        orsIdRank: Number(!sharesNumber(site, other)),
        distanceRank: distanceRankOf(site.site, other.site)
      }
      return {
        ...ranks,
        candidate: {
          reason: found ? found[0] : null,
          site: other.site,
          differences,
          agreeingFields,
          pairing: pairings.get(other) ?? null,
          chosenBy: choosersOf(other.site),
          group: groupOf(ranks)
        }
      }
    })
    .sort(
      (a, b) =>
        a.nameRank - b.nameRank ||
        a.orsIdRank - b.orsIdRank ||
        a.distanceRank - b.distanceRank ||
        reasonRank(a.candidate.reason) - reasonRank(b.candidate.reason) ||
        b.candidate.agreeingFields - a.candidate.agreeingFields ||
        pairingRank(site.site, a.candidate.pairing) -
          pairingRank(site.site, b.candidate.pairing)
    )
    .map(({ candidate }) => candidate)
