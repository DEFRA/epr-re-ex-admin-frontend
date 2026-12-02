import { fetchJsonFromBackend } from '#server/common/helpers/fetch-json-from-backend.js'
import { copyAsSeen, siteAsSeen } from './site-match-decisions.js'
import { siteMatchDecisionsPath } from './sites-to-match.js'

/**
 * @import { HapiRequest } from '#server/common/hapi-types.js'
 * @import { OverseasSiteRow } from './overseas-sites-csv.js'
 * @import { RegistrationServiceSiteRow } from './controller.registration-service-download.js'
 */

const resourceType = 'overseasSiteMatchDecisions'

const jsonApiMediaType = 'application/vnd.api+json'

/**
 * A person's decision about a 2026 site: the registration service copies it
 * is, none meaning it has no counterpart, and their reason, empty when they
 * gave none.
 * @typedef {{
 *   site: OverseasSiteRow,
 *   copies: RegistrationServiceSiteRow[],
 *   reason: string
 * }} DecisionToRecord
 */

/** @param {string} value */
const segment = (value) => encodeURIComponent(value)

/**
 * Records a person's decision through epr-backend, creating it, or changing
 * the decision the site already has.
 *
 * @param {HapiRequest} request
 * @param {DecisionToRecord} decision
 * @param {boolean} siteHasDecision
 */
export const recordSiteMatchDecision = (
  request,
  { site, copies, reason },
  siteHasDecision
) => {
  const key = {
    organisationNumber: String(site.orgId),
    registrationNumber: String(site.registrationNumber),
    orsId: String(site.orsId)
  }
  const decided = {
    site: siteAsSeen(site),
    counterpart: copies.map(copyAsSeen),
    reason
  }
  const headers = { 'Content-Type': jsonApiMediaType, Accept: jsonApiMediaType }

  if (siteHasDecision) {
    return fetchJsonFromBackend(
      request,
      `/organisations/${segment(key.organisationNumber)}/registrations/${segment(key.registrationNumber)}/overseas-sites/${segment(key.orsId)}/match-decision`,
      {
        method: 'PATCH',
        headers,
        body: JSON.stringify({
          data: {
            type: resourceType,
            id: `${key.organisationNumber}/${key.registrationNumber}/${key.orsId}`,
            attributes: decided
          }
        })
      }
    )
  }
  return fetchJsonFromBackend(request, siteMatchDecisionsPath, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      data: { type: resourceType, attributes: { ...key, ...decided } }
    })
  })
}
