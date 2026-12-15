import { matchRegistrations } from './overseas-site-matching.js'
import { registrationOf } from './site-match-decisions.js'

/**
 * @import { OverseasSiteRow } from '#server/routes/ors-upload/overseas-sites-csv.js'
 * @import { RegistrationServiceSiteRow } from './controller.registration-service-download.js'
 * @import { OverseasSiteMatches } from './overseas-site-matching.js'
 * @import { SiteMatchDecision } from './site-match-decisions.js'
 */

/**
 * One registration's rows and the decisions on its sites.
 * @typedef {{
 *   reExRows: OverseasSiteRow[],
 *   registrationServiceRows: RegistrationServiceSiteRow[],
 *   decisions: SiteMatchDecision[]
 * }} RegistrationRows
 */

/**
 * How many registrations were matched again, and the slowest of them.
 * @typedef {{
 *   registrations: number,
 *   recomputed: number,
 *   slowest: { ms: number, reExRows: number, registrationServiceRows: number }
 * }} MatchingStats
 */

/**
 * @param {OverseasSiteRow[]} reExRows
 * @param {RegistrationServiceSiteRow[]} registrationServiceRows
 * @param {SiteMatchDecision[]} decisions
 * @returns {Map<string, RegistrationRows>}
 */
const rowsByRegistration = (reExRows, registrationServiceRows, decisions) => {
  /** @type {Map<string, RegistrationRows>} */
  const registrations = new Map()
  /** @param {string} registration */
  const rowsOf = (registration) => {
    const rows = registrations.get(registration) ?? {
      reExRows: [],
      registrationServiceRows: [],
      decisions: []
    }
    registrations.set(registration, rows)
    return rows
  }
  for (const row of registrationServiceRows) {
    rowsOf(registrationOf(row)).registrationServiceRows.push(row)
  }
  for (const row of reExRows) {
    rowsOf(registrationOf(row)).reExRows.push(row)
  }
  for (const decision of decisions) {
    rowsOf(
      registrationOf({
        orgId: decision.organisationNumber,
        registrationNumber: decision.registrationNumber
      })
    ).decisions.push(decision)
  }
  return registrations
}

/**
 * Each registration's matches from the last call, with the rows they were
 * worked out from. Registrations are matched independently, so one whose rows
 * and decisions have not changed keeps its matches.
 *
 * @type {Map<string, { rows: string, matches: OverseasSiteMatches }>}
 */
let matchesByRegistration = new Map()

/**
 * @param {OverseasSiteMatches[]} parts - in registration order
 * @returns {OverseasSiteMatches}
 */
const mergeMatches = (parts) => ({
  candidates: new Map(parts.flatMap(({ candidates }) => [...candidates])),
  sameNumber: parts.flatMap(({ sameNumber }) => sameNumber),
  differentNumber: parts.flatMap(({ differentNumber }) => differentNumber),
  reExOnly: parts.flatMap(({ reExOnly }) => reExOnly),
  noCounterpart: parts.flatMap(({ noCounterpart }) => noCounterpart),
  registrationServiceOnly: parts.flatMap(
    ({ registrationServiceOnly }) => registrationServiceOnly
  )
})

const noneRecomputed = { ms: 0, reExRows: 0, registrationServiceRows: 0 }

/**
 * Matches the sites as matchRegistrations does, working out again only the
 * registrations whose rows or decisions changed since the last call, and says
 * how long they took.
 *
 * @param {OverseasSiteRow[]} reExRows
 * @param {RegistrationServiceSiteRow[]} registrationServiceRows - one row per site on each application
 * @param {SiteMatchDecision[]} [decisions] - every person's decision
 * @returns {{ matches: OverseasSiteMatches, stats: MatchingStats }}
 */
export const matchOverseasSitesTimed = (
  reExRows,
  registrationServiceRows,
  decisions = []
) => {
  const registrations = [
    ...rowsByRegistration(reExRows, registrationServiceRows, decisions)
  ].toSorted(([a], [b]) => a.localeCompare(b))
  /** @type {MatchingStats['slowest'][]} */
  const timings = []
  /** @type {typeof matchesByRegistration} */
  const kept = new Map()
  const parts = registrations.map(([registration, rows]) => {
    const rowsText = JSON.stringify(rows)
    const previous = matchesByRegistration.get(registration)
    if (previous?.rows === rowsText) {
      kept.set(registration, previous)
      return previous.matches
    }
    const start = performance.now()
    const matches = matchRegistrations(
      rows.reExRows,
      rows.registrationServiceRows,
      rows.decisions
    )
    timings.push({
      ms: Math.round(performance.now() - start),
      reExRows: rows.reExRows.length,
      registrationServiceRows: rows.registrationServiceRows.length
    })
    kept.set(registration, { rows: rowsText, matches })
    return matches
  })
  matchesByRegistration = kept
  return {
    matches: mergeMatches(parts),
    stats: {
      registrations: registrations.length,
      recomputed: timings.length,
      slowest: timings.toSorted((a, b) => b.ms - a.ms)[0] ?? noneRecomputed
    }
  }
}

/**
 * Matches the sites as matchRegistrations does, keeping each registration's
 * matches until its rows or decisions change.
 *
 * @param {OverseasSiteRow[]} reExRows
 * @param {RegistrationServiceSiteRow[]} registrationServiceRows - one row per site on each application
 * @param {SiteMatchDecision[]} [decisions] - every person's decision
 * @returns {OverseasSiteMatches}
 */
export const matchOverseasSites = (
  reExRows,
  registrationServiceRows,
  decisions = []
) =>
  matchOverseasSitesTimed(reExRows, registrationServiceRows, decisions).matches
