import { fetchJsonFromBackend } from '#server/common/helpers/fetch-json-from-backend.js'
import {
  registrationServiceErrorMessages,
  registrationServiceSitesPath
} from './controller.registration-service-download.js'
import { buildBackendPath } from './helpers.js'
import { yearOfDecidedSites } from './site-match-decisions.js'

/**
 * @import { Boom } from '@hapi/boom'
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
 * @param {HapiRequest} request
 * @returns {Promise<{ rows: RegistrationServiceSiteRow[] }>}
 */
const fetchRegistrationServiceSites = (request) =>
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
