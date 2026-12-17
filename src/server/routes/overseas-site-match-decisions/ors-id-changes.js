import { matchOverseasSites } from './kept-site-matches.js'
import { grantedAccreditationNumbers } from './overseas-site-matching.js'
import {
  toCsv,
  toCsvValue
} from '#server/routes/ors-upload/overseas-sites-csv.js'
import { decidableSites } from './site-decision-queue.js'
import { missingCopiesOf, registrationOf } from './site-match-decisions.js'

/**
 * @import { OverseasSiteRow } from '#server/routes/ors-upload/overseas-sites-csv.js'
 * @import { AccreditationNumberOf, OverseasSiteMatches, RegistrationServiceSite, SiteApplication } from './overseas-site-matching.js'
 * @import { MissingCopy } from './site-match-decisions.js'
 * @import { SitesToMatch } from './sites-to-match.js'
 */

/**
 * A change to the ORS ID of one registration service copy of a site, which the
 * admin UI applies through the registration service's endpoint. A new ORS ID of
 * null moves the copy off a 2026 site's ORS ID, and the registration service
 * then gives it a new one.
 * The site's name, country and address are those of the copy that changes.
 * The accreditation number is that of the accreditation the registration
 * holds in the copy's year, whichever application the copy is on.
 * @typedef {{
 *   registrationNumber: string,
 *   accreditationNumber: string | null,
 *   registrationMaterial: string | null,
 *   year: number,
 *   applicationReference: string | null,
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
 * @param {AccreditationNumberOf} accreditationNumberOf
 * @returns {OrsIdChange}
 */
const changeOf = (site, copy, newOrsId, accreditationNumberOf) => ({
  registrationNumber: String(site.registrationNumber),
  accreditationNumber: accreditationNumberOf({
    orgId: site.orgId,
    registrationNumber: site.registrationNumber,
    year: copy.year
  }),
  registrationMaterial: site.packagingWasteCategory ?? null,
  year: copy.year,
  applicationReference: copy.applicationReference ?? null,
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
 * @param {AccreditationNumberOf} accreditationNumberOf
 * @returns {OrsIdChange[]}
 */
const orsIdChangesOf = (reExRows, matches, accreditationNumberOf) => {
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
          return copy.orsId === takes
            ? []
            : [changeOf(site, copy, takes, accreditationNumberOf)]
        }
        return copy.orsId !== null &&
          orsIdsOf2026Sites.has(orsIdInRegistration(site, copy.orsId))
          ? [changeOf(site, copy, null, accreditationNumberOf)]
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
 * @param {Pick<SitesToMatch, 'reExRows' | 'registrationServiceRows' | 'decisions'>} sites - the 2026 sites, and every decision on them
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
      matchOverseasSites(reExRows, registrationServiceRows, decisions),
      grantedAccreditationNumbers(registrationServiceRows)
    )
  }
}

/**
 * When RA-580's fix reached production in the registration service: release
 * 0.154.0, the first production release after the fix merged, deployed at
 * 16:16:02 BST on 8 October 2026.
 */
const RA580_IN_PRODUCTION = new Date('2026-10-08T15:16:02Z')

/**
 * Whether the change's application was created before RA-580's fix reached
 * production, so its ORS IDs may be the registration service's doing. An
 * application with no creation time counts as before the fix, because only
 * applications from before the fix lack one.
 *
 * @param {Pick<OrsIdChange, 'applicationCreatedAt'>} change
 */
export const isBeforeFix = (change) =>
  change.applicationCreatedAt === null ||
  new Date(change.applicationCreatedAt) < RA580_IN_PRODUCTION

const orsIdChangeCsvHeaders = [
  'Registration number',
  'Accreditation number',
  'Registration material',
  'Application year',
  'Application reference',
  'Site ID',
  'Current ORS ID',
  'New ORS ID',
  'Application created',
  'Before fix',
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
      toCsvValue(change.accreditationNumber),
      toCsvValue(change.registrationMaterial),
      toCsvValue(change.year),
      toCsvValue(change.applicationReference),
      toCsvValue(change.siteId),
      toCsvValue(change.currentOrsId),
      toCsvValue(change.newOrsId),
      toCsvValue(change.applicationCreatedAt),
      isBeforeFix(change) ? 'Yes' : 'No',
      toCsvValue(change.operatorName),
      toCsvValue(change.siteName),
      toCsvValue(change.siteCountry),
      toCsvValue(change.siteAddress)
    ])
  ])
