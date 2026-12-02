/**
 * @import { OverseasSiteRow } from '#server/routes/ors-upload/overseas-sites-csv.js'
 * @import { RegistrationServiceSiteRow } from '#server/routes/ors-upload/controller.registration-service-download.js'
 * @import { SiteAsSeen, SiteMatchDecision } from '#server/routes/ors-upload/site-match-decisions.js'
 */

/**
 * A site's details as the decide page shows them, leaving out each blank.
 *
 * @param {OverseasSiteRow} row
 * @returns {SiteAsSeen}
 */
const asSeen = (row) => ({
  name: String(row.overseasReprocessorName),
  packagingWasteCategory: String(row.packagingWasteCategory),
  address: Object.fromEntries(
    Object.entries({
      line1: row.addressLine1,
      line2: row.addressLine2,
      townOrCity: row.cityOrTown,
      stateOrRegion: row.stateProvinceOrRegion,
      postcode: row.postcode,
      country: row.destinationCountry
    }).filter(([, value]) => value)
  )
})

/**
 * A decision that the 2026 site is the given registration service copies,
 * made on the sites as they are. No copies means it has no counterpart.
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
  site: asSeen(site),
  counterpart: copies.map((copy) => ({
    ...asSeen(copy),
    year: copy.year,
    applicationReference: copy.applicationReference ?? undefined,
    siteId: copy.siteId,
    orsId: copy.orsId ?? undefined
  })),
  decidedBy: {
    id: 'user-1',
    email: 'maintainer@example.com',
    name: 'Ann Maintainer'
  },
  decidedAt: '2026-12-01T10:00:00.000Z',
  ...overrides
})
