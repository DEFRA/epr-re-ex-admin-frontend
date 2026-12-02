import {
  copyAsSeen,
  siteAsSeen
} from '#server/routes/ors-upload/site-match-decisions.js'

/**
 * @import { OverseasSiteRow } from '#server/routes/ors-upload/overseas-sites-csv.js'
 * @import { RegistrationServiceSiteRow } from '#server/routes/ors-upload/controller.registration-service-download.js'
 * @import { SiteMatchDecision } from '#server/routes/ors-upload/site-match-decisions.js'
 */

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
  site: siteAsSeen(site),
  counterpart: copies.map(copyAsSeen),
  decidedBy: {
    id: 'user-1',
    email: 'maintainer@example.com',
    name: 'Ann Maintainer'
  },
  decidedAt: '2026-12-01T10:00:00.000Z',
  ...overrides
})
