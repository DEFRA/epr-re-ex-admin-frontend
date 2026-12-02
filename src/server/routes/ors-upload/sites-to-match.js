import { createExpiringCache } from '#server/common/helpers/expiring-cache.js'
import { fetchJsonFromBackend } from '#server/common/helpers/fetch-json-from-backend.js'
import {
  registrationServiceErrorMessages,
  registrationServiceSitesPath
} from './controller.registration-service-download.js'
import { buildBackendPath } from './helpers.js'
import { yearOfDecidedSites } from './site-match-decisions.js'

/**
 * @import { Boom } from '@hapi/boom'
 * @import { ExpiringCache } from '#server/common/helpers/expiring-cache.js'
 * @import { HapiRequest } from '#server/common/hapi-types.js'
 * @import { OverseasSiteRow } from './overseas-sites-csv.js'
 * @import { RegistrationServiceSiteRow } from './controller.registration-service-download.js'
 * @import { SiteMatchDecision } from './site-match-decisions.js'
 */

/**
 * Every person's decision, as the backend serves it in JSON:API.
 * @typedef {{ data: { attributes: SiteMatchDecision }[] }} SiteMatchDecisionsDocument
 */

/**
 * The sites both services hold for a year, and the decisions that apply to
 * them.
 * @typedef {{
 *   reExRows: OverseasSiteRow[],
 *   registrationServiceRows: RegistrationServiceSiteRow[],
 *   decisions: SiteMatchDecision[]
 * }} SitesToMatch
 */

const FIVE_MINUTES_MS = 5 * 60 * 1000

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
 * after a read succeeds. A failed read is not kept. A read asks the registration service about every exporter
 * registration, which its per-client rate limit counts, and the sites change
 * seldom. Every route that reads through it requires the scope to decide site
 * matches, because a cached read never reaches the backend's own check.
 *
 * @type {ExpiringCache<{ rows: RegistrationServiceSiteRow[] }>}
 */
export const registrationServiceSitesCache =
  createExpiringCache(FIVE_MINUTES_MS)

/**
 * @param {HapiRequest} request
 * @returns {Promise<{ rows: RegistrationServiceSiteRow[] }>}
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
 * Reads the sites both services hold for a year. A person's decisions apply
 * only to the year of the sites they decide on.
 *
 * @param {HapiRequest} request
 * @param {string} year
 * @returns {Promise<SitesToMatch>}
 */
export const fetchSitesToMatch = async (request, year) => {
  /** @type {[{ rows: OverseasSiteRow[] }, { rows: RegistrationServiceSiteRow[] }, SiteMatchDecisionsDocument]} */
  const [reEx, registrationService, decisions] = await Promise.all([
    fetchJsonFromBackend(request, buildBackendPath({ year, all: true })),
    fetchRegistrationServiceSites(request),
    fetchJsonFromBackend(request, siteMatchDecisionsPath)
  ])
  return {
    reExRows: reEx.rows,
    registrationServiceRows: registrationService.rows,
    decisions:
      year === yearOfDecidedSites
        ? decisions.data.map(({ attributes }) => attributes)
        : []
  }
}
