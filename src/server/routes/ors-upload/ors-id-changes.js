import { matchOverseasSites } from './kept-site-matches.js'
import { toCsv, toCsvValue } from './overseas-sites-csv.js'
import { decidableSites } from './site-decision-queue.js'
import { missingCopiesOf, registrationOf } from './site-match-decisions.js'

/**
 * @import { OverseasSiteRow } from './overseas-sites-csv.js'
 * @import { OverseasSiteMatches, RegistrationServiceSite, SiteApplication } from './overseas-site-matching.js'
 * @import { MissingCopy } from './site-match-decisions.js'
 * @import { SitesToMatch } from './sites-to-match.js'
 */

/**
 * A change to the ORS ID of one registration service copy of a site, which a
 * migration in the registration service applies. A new ORS ID of null moves
 * the copy off a 2026 site's ORS ID and leaves its new one to the migration.
 * The site's name, country and address are those of the copy that changes.
 * @typedef {{
 *   registrationNumber: string,
 *   registrationMaterial: string | null,
 *   year: number,
 *   applicationReference: string | null,
 *   accreditationNumber: string | null,
 *   siteId: number,
 *   currentOrsId: string | null,
 *   newOrsId: string | null,
 *   applicationCreatedAt: string | null,
 *   organisationNumber: string,
 *   siteName: string | null,
 *   siteCountry: string | null,
 *   siteAddress: string | null
 * }} OrsIdChange
 */

/**
 * An ORS ID change, with the name of the operator whose registration it is.
 * @typedef {OrsIdChange & { operatorName: string }} OrsIdChangeOfOperator
 */

/**
 * The list of ORS ID changes, or why it cannot be produced yet: a 2026 site
 * still needs a person, or a decision chose a registration service copy that
 * no longer exists.
 * @typedef {{ ready: true, changes: OrsIdChange[] }
 *   | {
 *       ready: false,
 *       sitesNeedingAPerson: number,
 *       missingCopies: MissingCopy[]
 *     }
 * } OrsIdChangeList
 */

/**
 * A registration service site, with the ORS ID of the 2026 site it is paired
 * with, if it is paired with one that has an ORS ID.
 * @typedef {{ site: RegistrationServiceSite, takes: string | null }} SiteTakingOrsId
 */

/**
 * @param {OverseasSiteRow | RegistrationServiceSite} site
 * @param {string} orsId
 */
const orsIdInRegistration = (site, orsId) => `${registrationOf(site)}#${orsId}`

/**
 * @param {RegistrationServiceSite} site
 * @param {SiteApplication} copy
 * @param {string | null} newOrsId
 * @returns {OrsIdChange}
 */
const changeOf = (site, copy, newOrsId) => ({
  registrationNumber: String(site.registrationNumber),
  registrationMaterial: site.packagingWasteCategory ?? null,
  year: copy.year,
  applicationReference: copy.applicationReference ?? null,
  accreditationNumber: copy.accreditationNumber,
  siteId: copy.siteId,
  currentOrsId: copy.orsId,
  newOrsId,
  applicationCreatedAt: copy.applicationCreatedAt,
  organisationNumber: String(site.orgId),
  siteName: copy.details.overseasReprocessorName ?? null,
  siteCountry: copy.details.destinationCountry ?? null,
  siteAddress: copy.details.formattedAddress ?? null
})

/**
 * A copy with no application reference sorts first in its year.
 *
 * @param {OrsIdChange} change
 */
const referenceOrderOf = (change) => change.applicationReference ?? ''

/**
 * @param {OrsIdChange} a
 * @param {OrsIdChange} b
 */
const byCopy = (a, b) =>
  a.registrationNumber.localeCompare(b.registrationNumber) ||
  a.year - b.year ||
  referenceOrderOf(a).localeCompare(referenceOrderOf(b)) ||
  a.siteId - b.siteId

/**
 * The ORS ID changes that give every 2026 site its 2026 ORS ID back. Each copy
 * of a registration service site paired with a 2026 site takes that site's
 * ORS ID. Any other copy holding a 2026 site's ORS ID in its registration
 * moves off it.
 *
 * @param {OverseasSiteRow[]} reExRows - the 2026 sites
 * @param {OverseasSiteMatches} matches
 * @returns {OrsIdChange[]}
 */
const orsIdChangesOf = (reExRows, matches) => {
  const orsIdsOf2026Sites = new Set(
    reExRows.flatMap((site) =>
      site.orsId ? [orsIdInRegistration(site, site.orsId)] : []
    )
  )
  /** @type {SiteTakingOrsId[]} */
  const sitesWithOrsIdTheyTake = [
    ...[...matches.sameNumber, ...matches.differentNumber].map(
      ({ reEx, registrationService }) => ({
        site: registrationService,
        takes: reEx.orsId || null
      })
    ),
    ...matches.registrationServiceOnly.map(({ site }) => ({
      site,
      takes: null
    }))
  ]

  return sitesWithOrsIdTheyTake
    .flatMap(({ site, takes }) =>
      site.applications.flatMap((copy) => {
        if (takes !== null) {
          return copy.orsId === takes ? [] : [changeOf(site, copy, takes)]
        }
        return copy.orsId !== null &&
          orsIdsOf2026Sites.has(orsIdInRegistration(site, copy.orsId))
          ? [changeOf(site, copy, null)]
          : []
      })
    )
    .sort(byCopy)
}

/**
 * The list of ORS ID changes, once no 2026 site needs a person and every copy
 * a decision chose still exists. Only a missing copy that a person can decide
 * again holds the list back.
 *
 * @param {SitesToMatch} sites - the 2026 sites, and every decision on them
 * @returns {OrsIdChangeList}
 */
export const orsIdChangeList = ({
  reExRows,
  registrationServiceRows,
  decisions
}) => {
  const decidable = decidableSites(reExRows, registrationServiceRows, decisions)
  const sitesNeedingAPerson = decidable.filter(
    ({ needsPerson }) => needsPerson
  ).length
  const missingCopies = missingCopiesOf(
    decisions,
    decidable.map(({ site }) => site),
    registrationServiceRows
  )
  if (sitesNeedingAPerson > 0 || missingCopies.length > 0) {
    return { ready: false, sitesNeedingAPerson, missingCopies }
  }
  return {
    ready: true,
    changes: orsIdChangesOf(
      reExRows,
      matchOverseasSites(reExRows, registrationServiceRows, decisions)
    )
  }
}

const orsIdChangeCsvHeaders = [
  'Registration number',
  'Registration material',
  'Application year',
  'Application reference',
  'Accreditation number',
  'Site ID',
  'Current ORS ID',
  'New ORS ID',
  'Application created',
  'Operator name',
  'Site name',
  'Site country',
  'Site address'
]

/** @param {OrsIdChangeOfOperator[]} changes */
export const orsIdChangesCsv = (changes) =>
  toCsv([
    orsIdChangeCsvHeaders,
    ...changes.map((change) => [
      toCsvValue(change.registrationNumber),
      toCsvValue(change.registrationMaterial),
      toCsvValue(change.year),
      toCsvValue(change.applicationReference),
      toCsvValue(change.accreditationNumber),
      toCsvValue(change.siteId),
      toCsvValue(change.currentOrsId),
      toCsvValue(change.newOrsId),
      toCsvValue(change.applicationCreatedAt),
      toCsvValue(change.operatorName),
      toCsvValue(change.siteName),
      toCsvValue(change.siteCountry),
      toCsvValue(change.siteAddress)
    ])
  ])
