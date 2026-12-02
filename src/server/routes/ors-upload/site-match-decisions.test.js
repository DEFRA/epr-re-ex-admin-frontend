import {
  changesSinceDecision,
  copyAsSeen,
  judgeDecisions,
  siteAsSeen
} from './site-match-decisions.js'

/**
 * @import { OverseasSiteRow } from './overseas-sites-csv.js'
 * @import { RegistrationServiceSiteRow } from './controller.registration-service-download.js'
 * @import { CopyAsSeen, SiteMatchDecision } from './site-match-decisions.js'
 * @import { RegistrationServiceSite } from './overseas-site-matching.js'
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
 * The registration service copy as the decide page shows it.
 *
 * @param {Partial<CopyAsSeen>} [overrides]
 * @returns {CopyAsSeen}
 */
const seenCopy = (overrides = {}) => ({
  year: 2027,
  applicationReference: 'APP-1',
  siteId: 1,
  orsId: '004',
  name: 'Bengal Steel Works',
  packagingWasteCategory: 'steel',
  address: { line1: '12 Mill Road', townOrCity: 'Kolkata', country: 'India' },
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
  site: {
    name: 'Bengal Steelworks',
    packagingWasteCategory: 'steel',
    address: {
      line1: '12 Mill Road',
      townOrCity: 'Kolkata',
      postcode: '700001',
      country: 'India'
    }
  },
  counterpart: [seenCopy()],
  reason: 'Same site, name spelt differently',
  decidedBy: {
    id: 'user-1',
    email: 'maintainer@example.com',
    name: 'Ann Maintainer'
  },
  decidedAt: '2026-12-01T10:00:00.000Z',
  ...overrides
})

/**
 * A registration service site with one copy for each row, on its application.
 *
 * @param {RegistrationServiceSiteRow[]} rows
 * @returns {RegistrationServiceSite}
 */
const siteWithCopies = (...rows) => {
  const [
    {
      year,
      orsId,
      applicationReference,
      applicationStatus,
      accreditationNumber,
      siteId,
      selected,
      ...details
    }
  ] = rows
  return {
    ...details,
    orsId: orsId ?? null,
    severalNumbers: false,
    applications: rows.map((row) => ({
      year: row.year,
      orsId: row.orsId ?? null,
      applicationReference: row.applicationReference,
      applicationStatus: row.applicationStatus,
      accreditationNumber: row.accreditationNumber ?? null,
      siteId: row.siteId,
      selected: row.selected
    }))
  }
}

/**
 * Judges the decisions where, unless the sites are given, each registration
 * service row is a site of its own.
 *
 * @param {SiteMatchDecision[]} decisions
 * @param {OverseasSiteRow[]} reExRows
 * @param {RegistrationServiceSiteRow[]} registrationServiceRows
 * @param {RegistrationServiceSite[]} [registrationServiceSites]
 */
const judge = (
  decisions,
  reExRows,
  registrationServiceRows,
  registrationServiceSites = registrationServiceRows.map((row) =>
    siteWithCopies(row)
  )
) =>
  judgeDecisions(
    decisions,
    reExRows,
    registrationServiceRows,
    () => registrationServiceSites
  )

describe('judgeDecisions', () => {
  test('Should apply a decision whose sites are as the person saw them', () => {
    const site = reExSite()
    const copy = registrationServiceSite()
    const recorded = decision()

    const judged = judge([recorded], [site], [copy])

    expect(judged.current.get(site)).toEqual({
      decision: recorded,
      copies: [copy]
    })
    expect(judged.stale.size).toBe(0)
  })

  test('Should give each chosen copy in the order the decision lists them', () => {
    const site = reExSite()
    const earlier = registrationServiceSite({
      year: 2026,
      applicationReference: 'APP-0'
    })
    const later = registrationServiceSite()

    const judged = judge(
      [
        decision({
          counterpart: [
            seenCopy(),
            seenCopy({ year: 2026, applicationReference: 'APP-0' })
          ]
        })
      ],
      [site],
      [earlier, later]
    )

    expect(judged.current.get(site)?.copies).toEqual([later, earlier])
  })

  test('Should apply a decision that the site has no counterpart', () => {
    const site = reExSite()

    const judged = judge(
      [decision({ counterpart: [] })],
      [site],
      [registrationServiceSite()]
    )

    expect(judged.current.get(site)?.copies).toEqual([])
  })

  test('Should name a copy with no application reference by its year and site id', () => {
    const site = reExSite()
    const copy = registrationServiceSite({ applicationReference: null })
    const { applicationReference, ...seenWithoutReference } = seenCopy()

    const judged = judge(
      [decision({ counterpart: [seenWithoutReference] })],
      [site],
      [copy]
    )

    expect(judged.current.get(site)?.copies).toEqual([copy])
  })

  test('Should hold a value left blank the same as one not held', () => {
    const site = reExSite({
      addressLine2: '',
      stateProvinceOrRegion: undefined
    })

    const judged = judge(
      [decision()],
      [site],
      [registrationServiceSite({ addressLine2: '' })]
    )

    expect(judged.current.has(site)).toBe(true)
  })

  test.each([
    ['a chosen copy is gone', [registrationServiceSite({ siteId: 2 })]],
    [
      'a chosen copy is in another registration',
      [registrationServiceSite({ registrationNumber: 'R26ER5000490002ST' })]
    ],
    [
      "a chosen copy's details differ",
      [registrationServiceSite({ cityOrTown: 'Howrah' })]
    ],
    [
      "a chosen copy's ORS ID differs",
      [registrationServiceSite({ orsId: '001' })]
    ],
    [
      'a chosen copy now holds a detail it did not',
      [registrationServiceSite({ postcode: '700002' })]
    ]
  ])('Should judge a decision stale when %s', (_, copies) => {
    const site = reExSite()

    const judged = judge([decision()], [site], copies)

    expect(judged.current.size).toBe(0)
    expect([...judged.stale]).toEqual([site])
  })

  test.each([
    ['its name', { overseasReprocessorName: 'Bengal Steel' }],
    ['its address', { addressLine1: '14 Mill Road' }],
    ['its packaging waste category', { packagingWasteCategory: 'aluminium' }],
    ['a detail it did not hold', { addressLine2: 'Block B' }]
  ])(
    'Should judge a decision stale when the 2026 site has changed %s',
    (_, overrides) => {
      const site = reExSite(overrides)

      const judged = judge([decision()], [site], [registrationServiceSite()])

      expect(judged.current.size).toBe(0)
      expect([...judged.stale]).toEqual([site])
    }
  )

  test('Should judge a decision stale when the chosen site has a copy it does not name', () => {
    const site = reExSite()
    const chosen = registrationServiceSite()
    const later = registrationServiceSite({
      year: 2028,
      applicationReference: 'APP-2'
    })

    const judged = judge(
      [decision()],
      [site],
      [chosen, later],
      [siteWithCopies(chosen, later)]
    )

    expect(judged.current.size).toBe(0)
    expect([...judged.stale]).toEqual([site])
    expect(judged.contested.size).toBe(0)
  })

  test('Should apply a decision that names every copy of the chosen site', () => {
    const site = reExSite()
    const chosen = registrationServiceSite()
    const later = registrationServiceSite({
      year: 2028,
      applicationReference: 'APP-2'
    })

    const judged = judge(
      [
        decision({
          counterpart: [
            seenCopy(),
            seenCopy({ year: 2028, applicationReference: 'APP-2' })
          ]
        })
      ],
      [site],
      [chosen, later],
      [siteWithCopies(chosen, later)]
    )

    expect(judged.current.get(site)?.copies).toEqual([chosen, later])
  })

  test('Should judge stale both decisions that name the same copy, as contested', () => {
    const first = reExSite()
    const second = reExSite({
      orsId: '002',
      overseasReprocessorName: 'Hooghly Steel',
      addressLine1: '7 Dock Road'
    })

    const judged = judge(
      [
        decision(),
        decision({
          orsId: '002',
          site: {
            name: 'Hooghly Steel',
            packagingWasteCategory: 'steel',
            address: {
              line1: '7 Dock Road',
              townOrCity: 'Kolkata',
              postcode: '700001',
              country: 'India'
            }
          }
        })
      ],
      [first, second],
      [registrationServiceSite()]
    )

    expect(judged.current.size).toBe(0)
    expect([...judged.stale]).toEqual([first, second])
    expect([...judged.contested.keys()]).toEqual([first, second])
    expect(judged.contested.get(first)?.copies).toEqual([
      registrationServiceSite()
    ])
  })

  test('Should apply a decision whose copy is also named by a stale decision', () => {
    const current = reExSite()
    const changed = reExSite({
      orsId: '002',
      overseasReprocessorName: 'Hooghly Steel Ltd',
      addressLine1: '7 Dock Road'
    })

    const judged = judge(
      [
        decision(),
        decision({
          orsId: '002',
          site: {
            name: 'Hooghly Steel',
            packagingWasteCategory: 'steel',
            address: { line1: '7 Dock Road', country: 'India' }
          }
        })
      ],
      [current, changed],
      [registrationServiceSite()]
    )

    expect([...judged.current.keys()]).toEqual([current])
    expect([...judged.stale]).toEqual([changed])
    expect(judged.contested.size).toBe(0)
  })

  test('Should ignore a decision whose 2026 site is gone', () => {
    const judged = judge(
      [decision({ orsId: '009' })],
      [reExSite()],
      [registrationServiceSite()]
    )

    expect(judged.current.size).toBe(0)
    expect(judged.stale.size).toBe(0)
  })

  test('Should judge stale a decision that names more than one 2026 site', () => {
    const first = reExSite()
    const second = reExSite()

    const judged = judge(
      [decision()],
      [first, second],
      [registrationServiceSite()]
    )

    expect(judged.current.size).toBe(0)
    expect([...judged.stale]).toEqual([first, second])
  })

  test('Should name a 2026 site by its organisation, registration and ORS ID', () => {
    const otherOrganisation = reExSite({ orgId: 500050 })
    const otherRegistration = reExSite({
      registrationNumber: 'R26ER5000490002ST'
    })
    const decided = reExSite()

    const judged = judge(
      [decision()],
      [otherOrganisation, otherRegistration, decided],
      [registrationServiceSite()]
    )

    expect([...judged.current.keys()]).toEqual([decided])
  })
})

describe('siteAsSeen', () => {
  test("Should give a 2026 site's details as a decision records them, leaving out each blank", () => {
    expect(
      siteAsSeen(reExSite({ addressLine2: '', stateProvinceOrRegion: null }))
    ).toEqual({
      name: 'Bengal Steelworks',
      packagingWasteCategory: 'steel',
      address: {
        line1: '12 Mill Road',
        townOrCity: 'Kolkata',
        postcode: '700001',
        country: 'India'
      }
    })
  })

  test('Should give a blank name and packaging waste category when the site holds none', () => {
    const seen = siteAsSeen(
      reExSite({ overseasReprocessorName: null, packagingWasteCategory: null })
    )

    expect(seen.name).toBe('')
    expect(seen.packagingWasteCategory).toBe('')
  })

  test('Should give every address field the site holds', () => {
    expect(
      siteAsSeen(
        reExSite({
          addressLine2: 'Block B',
          stateProvinceOrRegion: 'West Bengal'
        })
      ).address
    ).toEqual({
      line1: '12 Mill Road',
      line2: 'Block B',
      townOrCity: 'Kolkata',
      stateOrRegion: 'West Bengal',
      postcode: '700001',
      country: 'India'
    })
  })
})

describe('copyAsSeen', () => {
  test('Should give a registration service copy as a decision records it, named by its application', () => {
    expect(copyAsSeen(registrationServiceSite())).toEqual(seenCopy())
  })

  test('Should leave out an application reference and an ORS ID the copy does not hold', () => {
    const seen = copyAsSeen(
      registrationServiceSite({ applicationReference: null, orsId: null })
    )

    expect(seen).not.toHaveProperty('applicationReference')
    expect(seen).not.toHaveProperty('orsId')
  })

  test('Should record a decision that is judged current on the sites it was made on', () => {
    const site = reExSite({ addressLine2: '', stateProvinceOrRegion: null })
    const copies = [
      registrationServiceSite({ applicationReference: null, orsId: null }),
      registrationServiceSite({ year: 2026, applicationReference: 'APP-0' })
    ]

    const judged = judge(
      [
        decision({
          site: siteAsSeen(site),
          counterpart: copies.map(copyAsSeen)
        })
      ],
      [site],
      copies
    )

    expect(judged.current.get(site)?.copies).toEqual(copies)
  })
})

describe('changesSinceDecision', () => {
  test('Should name the fields of the 2026 site and of each chosen copy that have changed', () => {
    const site = reExSite({ addressLine1: '14 Mill Road' })
    const copy = registrationServiceSite({ cityOrTown: 'Howrah', orsId: '005' })

    expect(changesSinceDecision(decision(), site, [copy])).toEqual({
      site: ['addressLine1'],
      copies: [{ seen: seenCopy(), changed: ['cityOrTown', 'orsId'] }],
      gone: []
    })
  })

  test('Should say a chosen copy is gone when the registration no longer holds it', () => {
    const elsewhere = registrationServiceSite({
      registrationNumber: 'R26ER5000490002ST'
    })

    expect(changesSinceDecision(decision(), reExSite(), [elsewhere])).toEqual({
      site: [],
      copies: [],
      gone: [seenCopy()]
    })
  })

  test('Should name no change when only another decision made it stale', () => {
    expect(
      changesSinceDecision(decision(), reExSite(), [registrationServiceSite()])
    ).toEqual({
      site: [],
      copies: [{ seen: seenCopy(), changed: [] }],
      gone: []
    })
  })
})
