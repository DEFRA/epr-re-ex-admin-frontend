/**
 * @import { OverseasSiteRow } from '#server/routes/ors-upload/overseas-sites-csv.js'
 * @import { NumberReturn, RegistrationServiceSite, RenumberedPair, SitePair } from './overseas-site-matching.js'
 * @import { KeyedSite } from './site-comparison.js'
 */

/**
 * Every number a site has held.
 * @template S
 * @typedef {(site: S) => string[]} NumbersHeld
 */

/** @type {NumbersHeld<OverseasSiteRow>} */
export const numberOf = (site) => (site.orsId ? [site.orsId] : [])

/**
 * The site in a registration that holds each number. A site holds every number
 * it has held on any application, so several sites can have held one number.
 * The site whose latest application carries it holds it then, and otherwise
 * the first renumbered site to have held it, then the first of the rest.
 *
 * @param {Map<KeyedSite<OverseasSiteRow>, KeyedSite<RegistrationServiceSite>>} renumbered - re-ex site to its partner
 * @param {KeyedSite<RegistrationServiceSite>[]} registrationServiceSites - every site the registration service holds in the registration
 * @returns {Map<string | null, RegistrationServiceSite>}
 */
export const holdersIn = (renumbered, registrationServiceSites) => {
  /** @type {Map<string | null, RegistrationServiceSite>} */
  const holders = new Map()
  /**
   * @param {string[]} numbers
   * @param {RegistrationServiceSite} site
   */
  const holdAll = (numbers, site) => {
    for (const number of numbers) {
      if (!holders.has(number)) {
        holders.set(number, site)
      }
    }
  }
  for (const { site } of registrationServiceSites) {
    holdAll(numberOf(site), site)
  }
  for (const { numbers, site } of [
    ...renumbered.values(),
    ...registrationServiceSites
  ]) {
    holdAll(numbers, site)
  }
  return holders
}

/**
 * The re-ex number each registration service number moves to. A site gives up
 * every number it holds when it takes re-ex's. A site paired with a re-ex site
 * that has no number has nothing to move to, so it keeps its own.
 *
 * @param {Map<KeyedSite<OverseasSiteRow>, KeyedSite<RegistrationServiceSite>>} renumbered - re-ex site to its partner
 * @param {Map<string | null, RegistrationServiceSite>} holders - from holdersIn
 * @returns {Map<string | null, string>}
 */
export const numberMovesIn = (renumbered, holders) => {
  /** @type {Map<string | null, string>} */
  const moves = new Map()
  for (const [reExSite, partner] of renumbered) {
    const movesTo = reExSite.key.orsId
    for (const number of partner.numbers) {
      if (movesTo !== null && holders.get(number) === partner.site) {
        moves.set(number, movesTo)
      }
    }
  }
  return moves
}

/**
 * @callback RenumberedPairBuilder
 * @param {KeyedSite<OverseasSiteRow>} reExSite
 * @param {KeyedSite<RegistrationServiceSite>} partner
 * @param {SitePair} pair - the two sites as a pair
 * @returns {RenumberedPair}
 */

/**
 * Builds each renumbered pair in a registration from its sites as a pair,
 * adding how it takes re-ex's number back, found by following the sites that
 * hold each number in turn.
 *
 * @param {Map<string | null, RegistrationServiceSite>} holders - from holdersIn
 * @param {Map<string | null, string>} numberMoves - from numberMovesIn
 * @returns {RenumberedPairBuilder}
 */
export const renumberedPairsIn = (holders, numberMoves) => {
  /**
   * Follows the sites holding each number from `number` until the numbers run
   * free, come back to a number the `start` site holds, or reach a site that keeps
   * its number. A loop that misses `start` needs re-ex to give two sites one
   * number, and ends the chain.
   *
   * @param {string[]} start
   * @param {string} number
   * @returns {'chain' | 'swap' | { keptBy: RegistrationServiceSite, keptNumber: string }}
   */
  const endOfChain = (start, number) => {
    const seen = new Set()
    let next = number
    while (!start.includes(next)) {
      const holder = holders.get(next)
      const onward = numberMoves.get(next)
      if (!holder || seen.has(next)) {
        return 'chain'
      }
      if (onward === undefined) {
        return { keptBy: holder, keptNumber: next }
      }
      seen.add(next)
      next = onward
    }
    return 'swap'
  }

  /**
   * @param {KeyedSite<OverseasSiteRow>} reExSite
   * @param {KeyedSite<RegistrationServiceSite>} partner
   * @returns {NumberReturn}
   */
  const numberReturnOf = (reExSite, partner) => {
    const holder = holders.get(reExSite.key.orsId)
    const holderMovesTo = numberMoves.get(reExSite.key.orsId)
    if (!holder) {
      return { renumbering: 'free' }
    }
    if (holderMovesTo === undefined) {
      return { renumbering: 'clash', holder }
    }
    const end = endOfChain(
      partner.numbers.filter((number) => holders.get(number) === partner.site),
      holderMovesTo
    )
    return typeof end === 'string'
      ? { renumbering: end, holder, holderMovesTo }
      : { renumbering: 'blocked', ...end }
  }

  return (reExSite, partner, pair) => ({
    ...pair,
    ...numberReturnOf(reExSite, partner)
  })
}
