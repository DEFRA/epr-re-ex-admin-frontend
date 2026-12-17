import { createExpiringCache } from './expiring-cache.js'
import { fetchJsonFromBackend } from '#server/common/helpers/fetch-json-from-backend.js'
import {
  registrationServiceErrorMessages,
  registrationServiceSitesPath
} from './controller.registration-service-download.js'
import { buildBackendPath } from '#server/routes/ors-upload/helpers.js'
import { correctionsOf } from './ors-id-corrections.js'
import {
  decisionsAndFlagsOf,
  yearOfDecidedSites
} from './site-match-decisions.js'

/**
 * @import { Boom } from '@hapi/boom'
 * @import { ExpiringCache, Reading } from './expiring-cache.js'
 * @import { HapiRequest } from '#server/common/hapi-types.js'
 * @import { OverseasSiteRow } from '#server/routes/ors-upload/overseas-sites-csv.js'
 * @import { RegistrationServiceSiteRow } from './controller.registration-service-download.js'
 * @import { SiteMatchDecision } from './site-match-decisions.js'
 * @import { InvestigationFlag, RecordedDecision } from './site-match-decisions.js'
 * @import { AppliedSite } from './ors-id-corrections.js'
 */

/**
 * What the backend records on a 2026 site: a person's decision, what applying
 * its registration's ORS ID changes did to it, or both.
 * @typedef {(RecordedDecision & { application?: AppliedSite['application'] })
 *   | AppliedSite} SiteRecord
 */

/**
 * The registration service's sites, as the backend serves them.
 * @typedef {{ rows: RegistrationServiceSiteRow[] }} RegistrationServiceSitesDocument
 */

/**
 * Every site's record, as the backend serves it in JSON:API.
 * @typedef {{ data: { attributes: SiteRecord }[] }} SiteMatchDecisionsDocument
 */

/**
 * @param {SiteRecord} record
 * @returns {record is RecordedDecision}
 */
const isDecided = (record) => 'decidedBy' in record

/**
 * @param {SiteRecord} record
 * @returns {record is AppliedSite}
 */
const isApplied = (record) => record.application !== undefined

/**
 * When the read of the registration service's sites that this instance serves
 * started, and when this instance reads them again.
 * @typedef {{ startedAt: Date, refreshesAt: Date }} RegistrationServiceRead
 */

/**
 * The sites both services hold for a year, the decisions and investigation
 * flags that apply to them, the sites whose registration's ORS ID changes
 * were sent, when the registration service's sites were read, and when ORS ID
 * changes were first sent in any year, for the latest not refused.
 * @typedef {{
 *   reExRows: OverseasSiteRow[],
 *   registrationServiceRows: RegistrationServiceSiteRow[],
 *   registrationServiceRead: RegistrationServiceRead,
 *   latestSentAt: string | null,
 *   decisions: SiteMatchDecision[],
 *   flags: InvestigationFlag[],
 *   appliedSites: AppliedSite[]
 * }} SitesToMatch
 */

const FIVE_MINUTES_MS = 300000

export const siteMatchDecisionsPath = '/overseas-site-match-decisions'

export const matchingErrorMessage =
  'There was a problem matching the overseas reprocessing sites. Please try again.'

/** A failure reading the registration service's sites, told to the admin as its message. */
export class RegistrationServiceError extends Error {}

/**
 * What to tell an admin when the sites to match could not be read.
 *
 * @param {Error} error
 */
export const readFailureMessage = (error) =>
  error instanceof RegistrationServiceError
    ? error.message
    : matchingErrorMessage

/**
 * The registration service's sites, kept by each instance for five minutes
 * after a read succeeds. A read asks the registration service about every
 * exporter registration, which its per-client rate limit counts, and the sites
 * change seldom. A failed read is not kept. A read runs with the session of the
 * person whose page started it, and every page that shares it waits on it.
 *
 * @type {ExpiringCache<RegistrationServiceSitesDocument>}
 */
export const registrationServiceSitesCache =
  createExpiringCache(FIVE_MINUTES_MS)

/**
 * @param {HapiRequest} request
 * @returns {Promise<Reading<RegistrationServiceSitesDocument>>}
 */
const fetchRegistrationServiceSites = (request) =>
  registrationServiceSitesCache.read(() =>
    fetchJsonFromBackend(request, registrationServiceSitesPath).catch(
      /** @param {Boom} cause - fetchJsonFromBackend fails only with a Boom */
      (cause) => {
        throw new RegistrationServiceError(
          registrationServiceErrorMessages[cause.output.statusCode] ??
            matchingErrorMessage,
          { cause }
        )
      }
    )
  )

/**
 * When the latest ORS ID changes not refused by the registration service were
 * first sent to it, whatever their outcome.
 *
 * @param {AppliedSite[]} sites
 */
const latestSentAtOf = (sites) =>
  correctionsOf(sites)
    .map(({ appliedAt }) => appliedAt)
    .sort((a, b) => a.localeCompare(b))
    .at(-1) ?? null

/**
 * Whether ORS ID changes sent at `sentAt` may have changed the registration
 * service's sites after the read began, so the read may not show them.
 *
 * @param {string} sentAt
 * @param {RegistrationServiceRead} read
 */
export const isSentSinceRead = (sentAt, { startedAt }) =>
  Date.parse(sentAt) >= startedAt.getTime()

/**
 * Reads the sites both services hold for a year. A person's decisions and
 * flags, and what applying did to the sites, belong only to the year of the
 * sites they decide on.
 *
 * @param {HapiRequest} request
 * @param {string} year
 * @returns {Promise<SitesToMatch>}
 */
export const fetchSitesToMatch = async (request, year) => {
  /** @type {[{ rows: OverseasSiteRow[] }, Reading<RegistrationServiceSitesDocument>, SiteMatchDecisionsDocument]} */
  const [reEx, registrationService, recorded] = await Promise.all([
    fetchJsonFromBackend(request, buildBackendPath({ year, all: true })),
    fetchRegistrationServiceSites(request),
    fetchJsonFromBackend(request, siteMatchDecisionsPath)
  ])
  const allRecords = recorded.data.map(({ attributes }) => attributes)
  const records = year === yearOfDecidedSites ? allRecords : []
  return {
    reExRows: reEx.rows,
    registrationServiceRows: registrationService.value.rows,
    registrationServiceRead: {
      startedAt: registrationService.startedAt,
      refreshesAt: registrationService.expiresAt
    },
    latestSentAt: latestSentAtOf(allRecords.filter(isApplied)),
    ...decisionsAndFlagsOf(records.filter(isDecided)),
    appliedSites: records.filter(isApplied)
  }
}
