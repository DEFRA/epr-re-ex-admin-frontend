import { applyDecisions, chosenCopyOf } from './site-match-decisions.js'

/**
 * @import { OverseasSiteRow } from '#server/routes/ors-upload/overseas-sites-csv.js'
 * @import { RegistrationServiceSiteRow } from './controller.registration-service-download.js'
 * @import { ChosenCopy, SiteMatchDecision } from './site-match-decisions.js'
 */

/**
 * @param {Partial<OverseasSiteRow>} [overrides]
 * @returns {OverseasSiteRow}
 */
const reExSite = (overrides = {}) => ({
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
 * @param {Partial<RegistrationServiceSiteRow>} [overrides]
 * @returns {RegistrationServiceSiteRow}
 */
const registrationServiceSite = (overrides = {}) => ({
  orgId: 500049,
  registrationNumber: 'R26ER5000490001ST',
  packagingWasteCategory: 'steel',
  year: 2027,
  applicationReference: 'APP-1',
  applicationStatus: 'Approved',
  accreditationNumber: 'A27ER5000490001ST',
  siteId: 1,
  orsId: '004',
  selected: true,
  overseasReprocessorName: 'Bengal Steel Works',
  formattedAddress: '12 Mill Road, Kolkata, India',
  destinationCountry: 'India',
  addressLine1: '12 Mill Road',
  addressLine2: null,
  cityOrTown: 'Kolkata',
  coordinates: null,
  ...overrides
})

/**
 * @param {Partial<ChosenCopy>} [overrides]
 * @returns {ChosenCopy}
 */
const chosenCopy = (overrides = {}) => ({
  year: 2027,
  applicationReference: 'APP-1',
  siteId: 1,
  ...overrides
})

/**
 * @param {Partial<SiteMatchDecision>} [overrides]
 * @returns {SiteMatchDecision}
 */
const decision = (overrides = {}) => ({
  organisationNumber: '500049',
  registrationNumber: 'R26ER5000490001ST',
  orsId: '001',
  counterpart: [chosenCopy()],
  reason: 'Same site, name spelt differently',
  decidedBy: {
    id: 'user-1',
    email: 'maintainer@example.com',
    name: 'Ann Maintainer'
  },
  decidedAt: '2026-12-01T10:00:00.000Z',
  ...overrides
})

describe('applyDecisions', () => {
  test('Should apply a decision to its 2026 site with the copies it chose', () => {
    const site = reExSite()
    const copy = registrationServiceSite()
    const recorded = decision()

    const applied = applyDecisions([recorded], [site], [copy])

    expect(applied.get(site)).toEqual({
      decision: recorded,
      copies: [copy]
    })
  })

  test('Should give each chosen copy in the order the decision lists them', () => {
    const site = reExSite()
    const earlier = registrationServiceSite({
      year: 2026,
      applicationReference: 'APP-0'
    })
    const later = registrationServiceSite()

    const applied = applyDecisions(
      [
        decision({
          counterpart: [
            chosenCopy(),
            chosenCopy({ year: 2026, applicationReference: 'APP-0' })
          ]
        })
      ],
      [site],
      [earlier, later]
    )

    expect(applied.get(site)?.copies).toEqual([later, earlier])
  })

  test('Should apply a decision that the site has no counterpart', () => {
    const site = reExSite()

    const applied = applyDecisions(
      [decision({ counterpart: [] })],
      [site],
      [registrationServiceSite()]
    )

    expect(applied.get(site)?.copies).toEqual([])
  })

  test('Should name a copy with no application reference by its year and site id', () => {
    const site = reExSite()
    const copy = registrationServiceSite({ applicationReference: null })
    const { applicationReference, ...chosenWithoutReference } = chosenCopy()

    const applied = applyDecisions(
      [decision({ counterpart: [chosenWithoutReference] })],
      [site],
      [copy]
    )

    expect(applied.get(site)?.copies).toEqual([copy])
  })

  test('Should name a copy with a blank application reference as one with none', () => {
    const site = reExSite()
    const copy = registrationServiceSite({ applicationReference: '' })
    const { applicationReference, ...chosenWithoutReference } = chosenCopy()

    const applied = applyDecisions(
      [decision({ counterpart: [chosenWithoutReference] })],
      [site],
      [copy]
    )

    expect(applied.get(site)?.copies).toEqual([copy])
  })

  test("Should take each chosen copy only from the decision's registration", () => {
    const site = reExSite()
    const elsewhere = registrationServiceSite({
      registrationNumber: 'R26ER5000490002ST'
    })

    const applied = applyDecisions([decision()], [site], [elsewhere])

    expect(applied.get(site)?.copies).toEqual([])
  })

  test('Should ignore a decision whose 2026 site is gone', () => {
    const applied = applyDecisions(
      [decision({ orsId: '009' })],
      [reExSite()],
      [registrationServiceSite()]
    )

    expect(applied.size).toBe(0)
  })

  test('Should name a 2026 site by its organisation, registration and ORS ID', () => {
    const otherOrganisation = reExSite({ orgId: 500050 })
    const otherRegistration = reExSite({
      registrationNumber: 'R26ER5000490002ST'
    })
    const decided = reExSite()

    const applied = applyDecisions(
      [decision()],
      [otherOrganisation, otherRegistration, decided],
      [registrationServiceSite()]
    )

    expect([...applied.keys()]).toEqual([decided])
  })
})

describe('chosenCopyOf', () => {
  test('Should name a copy by its year, application reference and site id', () => {
    expect(chosenCopyOf(registrationServiceSite())).toEqual({
      year: 2027,
      applicationReference: 'APP-1',
      siteId: 1
    })
  })

  test('Should name a copy with no application reference by its year and site id alone', () => {
    expect(
      chosenCopyOf(registrationServiceSite({ applicationReference: '' }))
    ).toEqual({ year: 2027, siteId: 1 })
  })
})
