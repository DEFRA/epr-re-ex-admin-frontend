import { fetchJsonFromBackend } from '#server/common/helpers/fetch-json-from-backend.js'
import { chosenCopyOf } from './site-match-decisions.js'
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
 * is, none meaning it has no counterpart, or null meaning it needs
 * investigating, and their reason, empty when they gave none.
 * @typedef {{
 *   site: OverseasSiteRow,
 *   copies: RegistrationServiceSiteRow[] | null,
 *   reason: string
 * }} DecisionToRecord
 */

/** @param {string} value */
const segment = (value) => encodeURIComponent(value)

/** @param {OverseasSiteRow} site */
const decisionAddressOf = (site) =>
  `/organisations/${segment(String(site.orgId))}/registrations/${segment(String(site.registrationNumber))}/overseas-sites/${segment(String(site.orsId))}/match-decision`

/**
 * Removes a person's decision about a 2026 site through epr-backend, so the
 * matching rules decide it again.
 *
 * @param {HapiRequest} request
 * @param {OverseasSiteRow} site
 */
export const clearSiteMatchDecision = (request, site) =>
  fetchJsonFromBackend(request, decisionAddressOf(site), {
    method: 'DELETE',
    headers: { Accept: jsonApiMediaType }
  })

/**
 * Records a person's decision through epr-backend, creating it, or changing
 * the decision or flag the site already has.
 *
 * @param {HapiRequest} request
 * @param {DecisionToRecord} decision
 * @param {boolean} siteHasDecision - it has a decision or a flag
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
    counterpart: copies === null ? null : copies.map(chosenCopyOf),
    reason
  }
  const headers = { 'Content-Type': jsonApiMediaType, Accept: jsonApiMediaType }

  if (siteHasDecision) {
    return fetchJsonFromBackend(request, decisionAddressOf(site), {
      method: 'PATCH',
      headers,
      body: JSON.stringify({
        data: {
          type: resourceType,
          id: `${key.organisationNumber}/${key.registrationNumber}/${key.orsId}`,
          attributes: decided
        }
      })
    })
  }
  return fetchJsonFromBackend(request, siteMatchDecisionsPath, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      data: { type: resourceType, attributes: { ...key, ...decided } }
    })
  })
}
