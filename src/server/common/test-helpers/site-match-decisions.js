import { chosenCopyOf } from '#server/routes/ors-upload/site-match-decisions.js'

/**
 * @import { OverseasSiteRow } from '#server/routes/ors-upload/overseas-sites-csv.js'
 * @import { RegistrationServiceSiteRow } from '#server/routes/ors-upload/controller.registration-service-download.js'
 * @import { SiteMatchDecision } from '#server/routes/ors-upload/site-match-decisions.js'
 * @import { InvestigationFlag } from '#server/routes/ors-upload/investigation-flags.js'
 */

/**
 * A decision that the 2026 site is the given registration service copies.
 * No copies means it has no counterpart.
 *
 * @param {OverseasSiteRow} site
 * @param {RegistrationServiceSiteRow[]} copies
 * @param {Partial<SiteMatchDecision>} [overrides]
 * @returns {SiteMatchDecision}
 */
export const decisionOn = (site, copies, overrides = {}) => ({
  organisationNumber: String(site.orgId),
  registrationNumber: String(site.registrationNumber),
  orsId: String(site.orsId),
  counterpart: copies.map(chosenCopyOf),
  decidedBy: {
    id: 'user-1',
    email: 'maintainer@example.com',
    name: 'Ann Maintainer'
  },
  decidedAt: '2026-12-01T10:00:00.000Z',
  ...overrides
})

/**
 * A made-up 2026 overseas site.
 *
 * @param {Partial<OverseasSiteRow>} [overrides]
 * @returns {OverseasSiteRow}
 */
export const madeUpReExSite = (overrides = {}) => ({
  orgId: 500049,
  registrationNumber: 'R26ER5000490001ST',
  accreditationNumber: 'A26ER5000490001ST',
  orsId: '001',
  packagingWasteCategory: 'steel',
  destinationCountry: 'India',
  overseasReprocessorName: 'Bengal Steelworks',
  addressLine1: '12 Mill Road',
  addressLine2: null,
  cityOrTown: 'Kolkata',
  stateProvinceOrRegion: null,
  postcode: '700001',
  coordinates: null,
  validFrom: '2026-01-01',
  ...overrides
})

/**
 * A made-up registration service copy of a site, on a 2027 application.
 *
 * @param {Partial<RegistrationServiceSiteRow>} [overrides]
 * @returns {RegistrationServiceSiteRow}
 */
export const madeUpRegistrationServiceCopy = (overrides = {}) => ({
  orgId: 500049,
  registrationNumber: 'R26ER5000490001ST',
  packagingWasteCategory: 'steel',
  year: 2027,
  applicationReference: 'APP-1',
  applicationStatus: 'Approved',
  accreditationNumber: 'A27ER5000490001ST',
  siteId: 1,
  orsId: '001',
  selected: true,
  overseasReprocessorName: 'Bengal Steelworks',
  formattedAddress: '12 Mill Road, Kolkata, India',
  destinationCountry: 'India',
  addressLine1: '12 Mill Road',
  addressLine2: null,
  cityOrTown: 'Kolkata',
  coordinates: null,
  ...overrides
})

/**
 * A flag that a 2026 site needs investigating.
 *
 * @param {OverseasSiteRow} site
 * @param {string} note
 * @param {Partial<InvestigationFlag>} [overrides]
 * @returns {InvestigationFlag}
 */
export const flagOn = (site, note, overrides = {}) => ({
  organisationNumber: String(site.orgId),
  registrationNumber: String(site.registrationNumber),
  orsId: String(site.orsId),
  note,
  flaggedBy: {
    id: 'user-1',
    email: 'maintainer@example.com',
    name: 'Ann Maintainer'
  },
  flaggedAt: '2026-12-02T10:00:00.000Z',
  ...overrides
})

/**
 * The flags as the backend lists them in JSON:API.
 *
 * @param {InvestigationFlag[]} flags
 */
export const investigationFlagsDocument = (flags) => ({
  data: flags.map((attributes) => ({
    type: 'overseasSiteInvestigationFlags',
    id: `${attributes.organisationNumber}/${attributes.registrationNumber}/${attributes.orsId}`,
    attributes
  })),
  links: { self: '/overseas-site-investigation-flags' }
})
