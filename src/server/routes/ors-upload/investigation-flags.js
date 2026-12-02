import { fetchJsonFromBackend } from '#server/common/helpers/fetch-json-from-backend.js'
import { registrationOf } from './site-match-decisions.js'

/**
 * @import { HapiRequest } from '#server/common/hapi-types.js'
 * @import { OverseasSiteRow } from './overseas-sites-csv.js'
 */

/**
 * A person's note that a 2026 site needs investigating before anyone decides
 * it, as the backend serves it.
 * @typedef {{
 *   organisationNumber: string,
 *   registrationNumber: string,
 *   orsId: string,
 *   note: string,
 *   flaggedBy: { id: string, email: string, name?: string },
 *   flaggedAt: string
 * }} InvestigationFlag
 */

/** @typedef {{ data: { attributes: InvestigationFlag }[] }} InvestigationFlagsDocument */

export const investigationFlagsPath = '/overseas-site-investigation-flags'

const resourceType = 'overseasSiteInvestigationFlags'

const jsonApiMediaType = 'application/vnd.api+json'

/** @param {Pick<OverseasSiteRow, 'orgId' | 'registrationNumber' | 'orsId'>} site */
const siteKeyOf = (site) => `${registrationOf(site)}#${site.orsId}`

/**
 * Finds the flag on a 2026 site, if it has one.
 *
 * @param {InvestigationFlag[]} flags
 * @returns {(site: OverseasSiteRow) => InvestigationFlag | undefined}
 */
export const flagLookup = (flags) => {
  const flagsBySite = new Map(
    flags.map((flag) => [
      siteKeyOf({
        orgId: flag.organisationNumber,
        registrationNumber: flag.registrationNumber,
        orsId: flag.orsId
      }),
      flag
    ])
  )
  return (site) => flagsBySite.get(siteKeyOf(site))
}

/** @param {OverseasSiteRow} site */
const keyOf = (site) => ({
  organisationNumber: String(site.orgId),
  registrationNumber: String(site.registrationNumber),
  orsId: String(site.orsId)
})

/**
 * Flags a 2026 site for investigation through epr-backend.
 *
 * @param {HapiRequest} request
 * @param {OverseasSiteRow} site
 * @param {string} note
 */
export const recordInvestigationFlag = (request, site, note) =>
  fetchJsonFromBackend(request, investigationFlagsPath, {
    method: 'POST',
    headers: { 'Content-Type': jsonApiMediaType, Accept: jsonApiMediaType },
    body: JSON.stringify({
      data: { type: resourceType, attributes: { ...keyOf(site), note } }
    })
  })

/**
 * Clears the flag on a 2026 site through epr-backend.
 *
 * @param {HapiRequest} request
 * @param {OverseasSiteRow} site
 */
export const clearInvestigationFlag = (request, site) => {
  const { organisationNumber, registrationNumber, orsId } = keyOf(site)
  return fetchJsonFromBackend(
    request,
    `/organisations/${encodeURIComponent(organisationNumber)}/registrations/${encodeURIComponent(registrationNumber)}/overseas-sites/${encodeURIComponent(orsId)}/investigation-flag`,
    { method: 'DELETE', headers: { Accept: jsonApiMediaType } }
  )
}
