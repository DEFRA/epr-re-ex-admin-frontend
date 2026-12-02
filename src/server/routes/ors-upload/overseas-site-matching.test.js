import { decisionOn } from '#server/common/test-helpers/site-match-decisions.js'
import { matchOverseasSites } from './overseas-site-matching.js'

/**
 * @import { OverseasSiteRow } from './overseas-sites-csv.js'
 * @import { RegistrationServiceSiteRow } from './controller.registration-service-download.js'
 * @import { OverseasSiteMatches } from './overseas-site-matching.js'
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

const indusRecycling = {
  overseasReprocessorName: 'Indus Recycling',
  addressLine1: '4 Port Lane',
  cityOrTown: 'Mumbai'
}

const gangesMetals = {
  overseasReprocessorName: 'Ganges Metals',
  addressLine1: '3 River Street'
}

const volgaFibres = {
  overseasReprocessorName: 'Volga Fibres',
  addressLine1: '5 Quay Road'
}

/**
 * How each renumbered pair takes re-ex's number back, without the pair.
 *
 * @param {OverseasSiteMatches} matches
 */
const numberReturns = (matches) =>
  matches.differentNumber.map(
    ({
      reEx,
      registrationService,
      decision,
      severalCandidates,
      formerName,
      differences,
      ...numberReturn
    }) => numberReturn
  )

describe('matchOverseasSites', () => {
  test('Should pair sites whose details and number are the same', () => {
    const matches = matchOverseasSites(
      [reExSite()],
      [registrationServiceSite()]
    )

    expect(matches).toEqual({
      candidates: expect.any(Map),
      sameNumber: [
        {
          reEx: reExSite(),
          registrationService: {
            orgId: 500049,
            registrationNumber: 'R26ER5000490001ST',
            packagingWasteCategory: 'steel',
            orsId: '001',
            severalNumbers: false,
            overseasReprocessorName: 'Bengal Steelworks',
            formattedAddress: '12 Mill Road, Kolkata, India',
            destinationCountry: 'India',
            addressLine1: '12 Mill Road',
            addressLine2: null,
            cityOrTown: 'Kolkata',
            coordinates: null,
            applications: [
              {
                year: 2027,
                orsId: '001',
                applicationReference: 'APP-1',
                applicationStatus: 'Approved',
                accreditationNumber: 'A27ER5000490001ST',
                siteId: 1,
                selected: true
              }
            ]
          },
          decision: null,
          severalCandidates: false,
          formerName: false,
          differences: []
        }
      ],
      differentNumber: [],
      reExOnly: [],
      noCounterpart: [],
      registrationServiceOnly: []
    })
  })

  test('Should ignore case, whitespace, punctuation and a field one side leaves blank', () => {
    const matches = matchOverseasSites(
      [reExSite()],
      [
        registrationServiceSite({
          overseasReprocessorName: '  BENGAL   steelworks. ',
          destinationCountry: 'india',
          addressLine1: '12,  Mill-Road',
          cityOrTown: null
        })
      ]
    )

    expect(matches.sameNumber).toHaveLength(1)
  })

  test('Should ignore punctuation within a word', () => {
    const matches = matchOverseasSites(
      [reExSite({ overseasReprocessorName: "O'Neill Recycling" })],
      [registrationServiceSite({ overseasReprocessorName: 'ONeill Recycling' })]
    )

    expect(matches.sameNumber).toHaveLength(1)
  })

  test('Should pair sites whose country is written two ways or whose name has a company form, ignoring accents', () => {
    const matches = matchOverseasSites(
      [
        reExSite({
          destinationCountry: 'USA',
          overseasReprocessorName: 'Hudson Polymers LLC',
          cityOrTown: 'Newark'
        })
      ],
      [
        registrationServiceSite({
          destinationCountry: 'United States',
          overseasReprocessorName: 'Hudson Polymers',
          cityOrTown: 'Newárk'
        })
      ]
    )

    expect(matches.sameNumber).toHaveLength(1)
  })

  test.each([
    ['Acme Recycling (formerly Bengal Steelworks)', 'Bengal Steelworks Ltd'],
    ['Bengal Steelworks', 'Acme Recycling (f/k/a Bengal Steelworks Ltd)'],
    [
      'Acme Recycling (formerly Bengal Steelworks)',
      'Indus Recycling (formerly Bengal Steelworks)'
    ]
  ])(
    'Should pair a site named %s with one named %s on a former name, and mark the pair',
    (reExName, registrationServiceName) => {
      const matches = matchOverseasSites(
        [reExSite({ overseasReprocessorName: reExName })],
        [
          registrationServiceSite({
            overseasReprocessorName: registrationServiceName
          })
        ]
      )

      expect(matches.sameNumber).toEqual([
        expect.objectContaining({ formerName: true })
      ])
    }
  )

  test.each([
    ['Bengal Steelworks (previously Acme Recycling)', 'Bengal Steelworks'],
    [
      'Bengal Steelworks (formerly Acme Recycling)',
      'Bengal Steelworks (formerly Indus Recycling)'
    ]
  ])(
    'Should pair a site named %s with one named %s on its current name, without the former-name mark',
    (reExName, registrationServiceName) => {
      const matches = matchOverseasSites(
        [reExSite({ overseasReprocessorName: reExName })],
        [
          registrationServiceSite({
            overseasReprocessorName: registrationServiceName
          })
        ]
      )

      expect(matches.sameNumber).toEqual([
        expect.objectContaining({ formerName: false })
      ])
    }
  )

  test.each([
    ['address line 1', { cityOrTown: null }],
    ['town', { addressLine1: null }]
  ])(
    'Should pair on a former name when the %s agrees as well',
    (_, blankFields) => {
      const matches = matchOverseasSites(
        [
          reExSite({
            overseasReprocessorName:
              'Acme Recycling (formerly Bengal Steelworks)'
          })
        ],
        [registrationServiceSite(blankFields)]
      )

      expect(matches.sameNumber).toEqual([
        expect.objectContaining({ formerName: true })
      ])
    }
  )

  test('Should leave sites unpaired on a former name when no address line 1 or town agrees', () => {
    const matches = matchOverseasSites(
      [
        reExSite({
          overseasReprocessorName: 'Acme Recycling (formerly Bengal Steelworks)'
        })
      ],
      [registrationServiceSite({ addressLine1: null, cityOrTown: null })]
    )

    expect(matches.sameNumber).toEqual([])
    expect(matches.reExOnly).toEqual([
      {
        site: expect.objectContaining({ orsId: '001' }),
        nearMatches: [
          {
            reason: 'sameFormerName',
            site: expect.objectContaining({
              orsId: '001',
              overseasReprocessorName: 'Bengal Steelworks',
              addressLine1: null
            }),
            differences: ['formerNameOnly'],
            pairedWith: null
          }
        ],
        numberAlsoHeldBy: expect.objectContaining({
          overseasReprocessorName: 'Bengal Steelworks'
        })
      }
    ])
  })

  test('Should say a near match with no conflicting details shares only a former name', () => {
    const matches = matchOverseasSites(
      [
        reExSite(),
        reExSite({
          orsId: '002',
          overseasReprocessorName: 'Acme Recycling (formerly Bengal Steelworks)'
        })
      ],
      [registrationServiceSite()]
    )

    expect(matches.reExOnly).toEqual([
      {
        site: expect.objectContaining({ orsId: '002' }),
        nearMatches: [
          expect.objectContaining({
            reason: 'noConflictingDetailsUnderFormerName'
          })
        ],
        numberAlsoHeldBy: null
      }
    ])
  })

  test('Should keep apart a site whose name only contains the other name', () => {
    const matches = matchOverseasSites(
      [reExSite({ overseasReprocessorName: 'Bengal' })],
      [
        registrationServiceSite({
          overseasReprocessorName: 'Bengal Steelworks'
        })
      ]
    )

    expect(matches.sameNumber).toHaveLength(0)
  })

  test('Should keep apart sites with the same name and address in countries that are not aliases', () => {
    const matches = matchOverseasSites(
      [reExSite({ destinationCountry: 'North Korea' })],
      [registrationServiceSite({ destinationCountry: 'South Korea' })]
    )

    expect(matches.sameNumber).toHaveLength(0)
  })

  test('Should pair sites when the registration service leaves an address field blank', () => {
    const matches = matchOverseasSites(
      [reExSite({ addressLine2: 'Unit 4', stateProvinceOrRegion: 'Bengal' })],
      [registrationServiceSite({ addressLine1: null, addressLine2: '' })]
    )

    expect(matches.sameNumber).toHaveLength(1)
  })

  test('Should pair sites when re-ex leaves an address field blank', () => {
    const matches = matchOverseasSites(
      [reExSite({ addressLine1: null, cityOrTown: '' })],
      [
        registrationServiceSite({
          addressLine2: 'Unit 4',
          stateProvinceOrRegion: 'Bengal'
        })
      ]
    )

    expect(matches.sameNumber).toHaveLength(1)
  })

  const fieldsComparedWhenBothHeld = [
    ['addressLine1', '12 Mill Road', '14 Mill Road'],
    ['addressLine2', 'Unit 4', 'Unit 5'],
    ['cityOrTown', 'Kolkata', 'Howrah'],
    ['stateProvinceOrRegion', 'Bengal', 'Odisha'],
    ['postcode', '700001', '700002'],
    ['packagingWasteCategory', 'steel', 'aluminium']
  ]

  test.each(fieldsComparedWhenBothHeld)(
    'Should pair sites that have held the same number whose %s differs when both hold it, naming the difference for a person to check',
    (field, reExValue, registrationServiceValue) => {
      const matches = matchOverseasSites(
        [reExSite({ [field]: reExValue })],
        [registrationServiceSite({ [field]: registrationServiceValue })]
      )

      expect(matches.sameNumber).toEqual([
        {
          reEx: expect.objectContaining({ [field]: reExValue }),
          registrationService: expect.objectContaining({
            [field]: registrationServiceValue
          }),
          decision: null,
          severalCandidates: false,
          formerName: false,
          differences: [field]
        }
      ])
      expect(matches.differentNumber).toEqual([])
      expect(matches.reExOnly).toEqual([])
      expect(matches.registrationServiceOnly).toEqual([])
    }
  )

  test.each(fieldsComparedWhenBothHeld)(
    'Should never pair sites that have held no number in common whose %s differs when both hold it',
    (field, reExValue, registrationServiceValue) => {
      const matches = matchOverseasSites(
        [reExSite({ orsId: '001', [field]: reExValue })],
        [
          registrationServiceSite({
            orsId: '002',
            [field]: registrationServiceValue
          })
        ]
      )

      expect(matches.sameNumber).toEqual([])
      expect(matches.differentNumber).toEqual([])
      expect(matches.reExOnly).toEqual([
        {
          site: expect.objectContaining({ [field]: reExValue }),
          nearMatches: [
            {
              reason: 'sameName',
              site: expect.objectContaining({
                [field]: registrationServiceValue
              }),
              differences: [field],
              pairedWith: null
            }
          ],
          numberAlsoHeldBy: null
        }
      ])
    }
  )

  test('Should name every field that differs in a pair whose address differs', () => {
    const matches = matchOverseasSites(
      [reExSite()],
      [
        registrationServiceSite({
          addressLine1: '14 Mill Road',
          cityOrTown: 'Howrah',
          packagingWasteCategory: 'aluminium'
        })
      ]
    )

    expect(matches.sameNumber).toEqual([
      expect.objectContaining({
        differences: ['addressLine1', 'cityOrTown', 'packagingWasteCategory']
      })
    ])
  })

  test('Should pair a site whose address differs with the registration service site that held its number on an earlier application', () => {
    const matches = matchOverseasSites(
      [reExSite({ orsId: '001' })],
      [
        registrationServiceSite({ year: 2027, orsId: '001' }),
        registrationServiceSite({ year: 2028, orsId: '004' })
      ].map((row) => ({ ...row, cityOrTown: 'Howrah' }))
    )

    expect(matches.sameNumber).toEqual([
      expect.objectContaining({
        registrationService: expect.objectContaining({ orsId: '004' }),
        differences: ['cityOrTown']
      })
    ])
    expect(matches.reExOnly).toEqual([])
  })

  test.each([
    ['name', { overseasReprocessorName: 'Indus Recycling' }],
    ['country', { destinationCountry: 'Bangladesh' }]
  ])(
    'Should never pair sites that have held the same number when the %s differs as well as the address',
    (_, details) => {
      const matches = matchOverseasSites(
        [reExSite()],
        [registrationServiceSite({ cityOrTown: 'Howrah', ...details })]
      )

      expect(matches.sameNumber).toEqual([])
      expect(matches.differentNumber).toEqual([])
      expect(matches.reExOnly).toHaveLength(1)
      expect(matches.registrationServiceOnly).toHaveLength(1)
    }
  )

  test('Should pair sites that have held the same number on a former name whose address differs only when address line 1 or the town agrees', () => {
    const matches = matchOverseasSites(
      [
        reExSite({
          orsId: '001',
          overseasReprocessorName: 'Acme Recycling (formerly Bengal Steelworks)'
        }),
        reExSite({
          orsId: '002',
          overseasReprocessorName: 'Acme Metals (formerly Ganges Metals)',
          addressLine1: '3 River Street',
          cityOrTown: 'Kolkata'
        })
      ],
      [
        registrationServiceSite({
          orsId: '001',
          packagingWasteCategory: 'aluminium'
        }),
        registrationServiceSite({
          orsId: '002',
          overseasReprocessorName: 'Ganges Metals',
          addressLine1: '5 Quay Road',
          cityOrTown: 'Howrah'
        })
      ]
    )

    expect(matches.sameNumber).toEqual([
      expect.objectContaining({
        reEx: expect.objectContaining({ orsId: '001' }),
        formerName: true,
        differences: ['packagingWasteCategory']
      })
    ])
    expect(matches.reExOnly).toEqual([
      expect.objectContaining({
        site: expect.objectContaining({ orsId: '002' })
      })
    ])
  })

  test('Should pair a site with the site that has held its number despite a differing address, ahead of one that agrees on every field held but holds another number', () => {
    const matches = matchOverseasSites(
      [reExSite({ orsId: '001' })],
      [
        registrationServiceSite({
          siteId: 1,
          orsId: '001',
          cityOrTown: 'Howrah'
        }),
        registrationServiceSite({ siteId: 2, orsId: '004' })
      ]
    )

    expect(matches.sameNumber).toEqual([
      expect.objectContaining({
        registrationService: expect.objectContaining({
          orsId: '001',
          cityOrTown: 'Howrah'
        }),
        severalCandidates: true,
        differences: ['cityOrTown']
      })
    ])
    expect(matches.differentNumber).toEqual([])
    expect(matches.registrationServiceOnly).toEqual([
      expect.objectContaining({
        site: expect.objectContaining({ orsId: '004' })
      })
    ])
  })

  test('Should pair a registration service site with the re-ex site that holds its number despite a differing address, ahead of one whose blank address lets it agree on every field held', () => {
    const matches = matchOverseasSites(
      [
        reExSite({ orsId: '001', cityOrTown: 'Howrah' }),
        reExSite({ orsId: '002', addressLine1: null, cityOrTown: null })
      ],
      [registrationServiceSite({ orsId: '001' })]
    )

    expect(matches.sameNumber).toEqual([
      expect.objectContaining({
        reEx: expect.objectContaining({ orsId: '001', cityOrTown: 'Howrah' }),
        severalCandidates: true,
        differences: ['cityOrTown']
      })
    ])
    expect(matches.differentNumber).toEqual([])
    expect(matches.reExOnly).toEqual([
      expect.objectContaining({
        site: expect.objectContaining({ orsId: '002' }),
        numberAlsoHeldBy: null
      })
    ])
  })

  test('Should mark a pair whose address differs as having several candidates when another site that has held its number differs only on its address too', () => {
    const matches = matchOverseasSites(
      [reExSite({ orsId: '001', addressLine1: '12 Mill Road' })],
      [
        registrationServiceSite({ orsId: '001', addressLine1: '14 Mill Road' }),
        registrationServiceSite({
          year: 2027,
          orsId: '001',
          addressLine1: '16 Mill Road'
        }),
        registrationServiceSite({
          year: 2028,
          orsId: '004',
          addressLine1: '16 Mill Road'
        })
      ]
    )

    expect(matches.sameNumber).toEqual([
      expect.objectContaining({
        severalCandidates: true,
        differences: ['addressLine1']
      })
    ])
    expect(matches.registrationServiceOnly).toHaveLength(1)
  })

  test('Should pair a site with the site that has held its number and agrees on every field held, ahead of one that has held it but whose address differs, and mark it as having several candidates', () => {
    const matches = matchOverseasSites(
      [reExSite({ orsId: '001' })],
      [
        registrationServiceSite({ siteId: 1, orsId: '001' }),
        registrationServiceSite({
          siteId: 2,
          orsId: '001',
          cityOrTown: 'Howrah'
        })
      ]
    )

    expect(matches.sameNumber).toEqual([
      expect.objectContaining({
        registrationService: expect.objectContaining({ cityOrTown: 'Kolkata' }),
        severalCandidates: true,
        differences: []
      })
    ])
  })

  test('Should flag a clash with a site paired despite its differing address, since it keeps the number it shares', () => {
    const matches = matchOverseasSites(
      [
        reExSite({ orsId: '001', cityOrTown: 'Howrah' }),
        reExSite({ orsId: '003', ...gangesMetals })
      ],
      [
        registrationServiceSite({ year: 2027, orsId: '003' }),
        registrationServiceSite({ year: 2028, orsId: '001' }),
        registrationServiceSite({ orsId: '007', ...gangesMetals })
      ]
    )

    expect(matches.sameNumber).toEqual([
      expect.objectContaining({
        reEx: expect.objectContaining({ orsId: '001' }),
        differences: ['cityOrTown']
      })
    ])
    expect(numberReturns(matches)).toEqual([
      {
        renumbering: 'clash',
        holder: expect.objectContaining({
          orsId: '001',
          overseasReprocessorName: 'Bengal Steelworks'
        })
      }
    ])
    expect(matches.reExOnly).toEqual([])
    expect(matches.registrationServiceOnly).toEqual([])
  })

  test.each([
    ['name', { overseasReprocessorName: null }],
    ['country', { destinationCountry: null }]
  ])(
    'Should never pair sites when the %s is blank on one side, whatever the address',
    (_, blank) => {
      const matches = matchOverseasSites(
        [reExSite()],
        [registrationServiceSite(blank)]
      )

      expect(matches.sameNumber).toEqual([])
      expect(matches.differentNumber).toEqual([])
    }
  )

  test.each([
    [
      'name differs',
      { overseasReprocessorName: 'Indus Recycling' },
      'sameAddressLine1',
      'overseasReprocessorName'
    ],
    [
      'name is blank',
      { overseasReprocessorName: null },
      'sameAddressLine1',
      'overseasReprocessorName'
    ],
    [
      'country differs',
      { destinationCountry: 'Bangladesh' },
      'sameName',
      'destinationCountry'
    ],
    [
      'country is blank',
      { destinationCountry: null },
      'sameName',
      'destinationCountry'
    ]
  ])(
    'Should say what stopped a pair when the %s',
    (_, registrationServiceDetails, reason, difference) => {
      const matches = matchOverseasSites(
        [reExSite({ orsId: '001' })],
        [
          registrationServiceSite({
            orsId: '002',
            ...registrationServiceDetails
          })
        ]
      )

      expect(matches.reExOnly).toEqual([
        expect.objectContaining({
          nearMatches: [
            {
              reason,
              site: expect.objectContaining(registrationServiceDetails),
              differences: [difference],
              pairedWith: null
            }
          ]
        })
      ])
    }
  )

  test('Should name every detail that stops a pair, the name and country first', () => {
    const matches = matchOverseasSites(
      [reExSite({ orsId: '001' })],
      [
        registrationServiceSite({
          orsId: '001',
          overseasReprocessorName: 'Indus Recycling',
          destinationCountry: 'Bangladesh',
          cityOrTown: 'Dhaka',
          packagingWasteCategory: 'glass'
        })
      ]
    )

    expect(matches.reExOnly[0].nearMatches).toEqual([
      expect.objectContaining({
        reason: 'sameAddressLine1',
        differences: [
          'overseasReprocessorName',
          'destinationCountry',
          'cityOrTown',
          'packagingWasteCategory'
        ]
      })
    ])
  })

  test('Should name the re-ex site a registration service candidate is already paired with', () => {
    const matches = matchOverseasSites(
      [reExSite(), reExSite({ orsId: '002', cityOrTown: 'Howrah' })],
      [registrationServiceSite()]
    )

    expect(matches.reExOnly).toEqual([
      expect.objectContaining({
        site: expect.objectContaining({ orsId: '002' }),
        nearMatches: [
          {
            reason: 'sameName',
            site: expect.objectContaining({ orsId: '001' }),
            differences: ['cityOrTown'],
            pairedWith: expect.objectContaining({
              orsId: '001',
              cityOrTown: 'Kolkata'
            })
          }
        ]
      })
    ])
  })

  test('Should name the registration service site a re-ex candidate is already paired with', () => {
    const matches = matchOverseasSites(
      [reExSite()],
      [
        registrationServiceSite(),
        registrationServiceSite({
          siteId: 2,
          orsId: '002',
          cityOrTown: 'Howrah'
        })
      ]
    )

    expect(matches.registrationServiceOnly).toEqual([
      expect.objectContaining({
        site: expect.objectContaining({ orsId: '002' }),
        nearMatches: [
          {
            reason: 'sameName',
            site: expect.objectContaining({ orsId: '001' }),
            differences: ['cityOrTown'],
            pairedWith: expect.objectContaining({
              orsId: '001',
              cityOrTown: 'Kolkata'
            })
          }
        ]
      })
    ])
  })

  test('Should list a site that held the same ORS ID on an earlier application as a candidate', () => {
    const matches = matchOverseasSites(
      [reExSite({ orsId: '001' })],
      [
        registrationServiceSite({
          year: 2027,
          orsId: '001',
          ...indusRecycling
        }),
        registrationServiceSite({ year: 2028, orsId: '004', ...indusRecycling })
      ]
    )

    expect(matches.reExOnly[0].nearMatches).toEqual([
      expect.objectContaining({
        reason: 'sameOrsId',
        site: expect.objectContaining({ orsId: '004', ...indusRecycling })
      })
    ])
  })

  test('Should pair with the candidate that shares the number when a blank field leaves two candidates', () => {
    const matches = matchOverseasSites(
      [reExSite({ orsId: '002' })],
      [
        registrationServiceSite({
          siteId: 1,
          orsId: '001',
          addressLine1: null
        }),
        registrationServiceSite({ siteId: 2, orsId: '002' })
      ]
    )

    expect(matches.sameNumber).toEqual([
      {
        reEx: expect.objectContaining({ orsId: '002' }),
        registrationService: expect.objectContaining({ orsId: '002' }),
        decision: null,
        severalCandidates: true,
        formerName: false,
        differences: []
      }
    ])
    expect(matches.differentNumber).toEqual([])
    expect(matches.registrationServiceOnly).toEqual([
      {
        site: expect.objectContaining({ orsId: '001' }),
        nearMatches: [
          expect.objectContaining({ reason: 'noConflictingDetails' })
        ],
        numberNeededBy: [],
        numberAlsoHeldBy: []
      }
    ])
  })

  test('Should pair as needing a different number when a blank field leaves two candidates and neither shares the number', () => {
    const matches = matchOverseasSites(
      [reExSite({ orsId: '005' })],
      [
        registrationServiceSite({
          siteId: 1,
          orsId: '001',
          addressLine1: null
        }),
        registrationServiceSite({ siteId: 2, orsId: '002' })
      ]
    )

    expect(matches.sameNumber).toEqual([])
    expect(matches.differentNumber).toEqual([
      {
        reEx: expect.objectContaining({ orsId: '005' }),
        registrationService: expect.objectContaining({ orsId: '001' }),
        decision: null,
        severalCandidates: true,
        formerName: false,
        differences: [],
        renumbering: 'free'
      }
    ])
  })

  test('Should move a site with a blank field to another candidate when that lets a second site pair', () => {
    const matches = matchOverseasSites(
      [
        reExSite({ orsId: '001', addressLine1: null }),
        reExSite({ orsId: '002', addressLine1: '12 Mill Road' })
      ],
      [
        registrationServiceSite({ siteId: 1, orsId: '003' }),
        registrationServiceSite({
          siteId: 2,
          orsId: '004',
          addressLine1: '4 Port Lane'
        })
      ]
    )

    expect(
      matches.differentNumber.map(({ reEx, registrationService }) => [
        reEx.orsId,
        registrationService.orsId
      ])
    ).toEqual([
      ['001', '004'],
      ['002', '003']
    ])
    expect(matches.reExOnly).toEqual([])
  })

  test('Should keep the first pair when its site has no other candidate to move to', () => {
    const matches = matchOverseasSites(
      [
        reExSite({ orsId: '001', addressLine1: null }),
        reExSite({ orsId: '002' })
      ],
      [registrationServiceSite({ orsId: '003' })]
    )

    expect(
      matches.differentNumber.map(({ reEx, registrationService }) => [
        reEx.orsId,
        registrationService.orsId
      ])
    ).toEqual([['001', '003']])
    expect(matches.reExOnly).toEqual([
      {
        site: expect.objectContaining({ orsId: '002' }),
        nearMatches: [
          expect.objectContaining({ reason: 'noConflictingDetails' })
        ],
        numberAlsoHeldBy: null
      }
    ])
  })

  test('Should keep the pair that shares the number even when another site matches its partner on more fields', () => {
    const matches = matchOverseasSites(
      [
        reExSite({ orsId: '001', addressLine1: null }),
        reExSite({ orsId: '002' })
      ],
      [
        registrationServiceSite({ siteId: 1, orsId: '001' }),
        registrationServiceSite({
          siteId: 2,
          orsId: '003',
          addressLine1: '4 Port Lane'
        })
      ]
    )

    expect(
      matches.sameNumber.map(({ reEx, registrationService }) => [
        reEx.orsId,
        registrationService.orsId
      ])
    ).toEqual([['001', '001']])
    expect(matches.reExOnly.map(({ site }) => site.orsId)).toEqual(['002'])
    expect(
      matches.registrationServiceOnly.map(({ site }) => site.orsId)
    ).toEqual(['003'])
  })

  test('Should mark a pair whose sites each had one possible partner as having one candidate', () => {
    const matches = matchOverseasSites(
      [reExSite({ orsId: '001' }), reExSite({ orsId: '002', ...gangesMetals })],
      [
        registrationServiceSite({ orsId: '001' }),
        registrationServiceSite({ orsId: '002', ...gangesMetals })
      ]
    )

    expect(
      matches.sameNumber.map(({ severalCandidates }) => severalCandidates)
    ).toEqual([false, false])
  })

  test('Should mark a pair as having several candidates when its registration service site could pair with another re-ex site', () => {
    const matches = matchOverseasSites(
      [
        reExSite({ orsId: '001', cityOrTown: 'Kolkata' }),
        reExSite({ orsId: '002', cityOrTown: 'Howrah' })
      ],
      [
        registrationServiceSite({
          orsId: '001',
          addressLine1: null,
          cityOrTown: null
        })
      ]
    )

    expect(matches.sameNumber).toEqual([
      expect.objectContaining({ severalCandidates: true })
    ])
  })

  test('Should mark a pair as having several candidates when its re-ex site could pair with another registration service site', () => {
    const matches = matchOverseasSites(
      [reExSite({ orsId: '005', addressLine1: null })],
      [
        registrationServiceSite({ siteId: 1, orsId: '001' }),
        registrationServiceSite({
          siteId: 2,
          orsId: '002',
          addressLine1: '4 Port Lane'
        })
      ]
    )

    expect(matches.differentNumber).toEqual([
      expect.objectContaining({ severalCandidates: true })
    ])
  })

  test('Should never pair or flag sites on details that have neither a name nor an address line 1', () => {
    const noDetails = { overseasReprocessorName: null, addressLine1: null }
    const matches = matchOverseasSites(
      [reExSite({ orsId: '001', ...noDetails })],
      [registrationServiceSite({ orsId: '002', ...noDetails })]
    )

    expect(matches.differentNumber).toEqual([])
    expect(matches.reExOnly).toEqual([
      {
        site: expect.objectContaining({ orsId: '001' }),
        nearMatches: [],
        numberAlsoHeldBy: null
      }
    ])
  })

  test('Should pair a site the registration service renumbered, such as one whose number was dropped after re-accreditation opened', () => {
    const matches = matchOverseasSites(
      [reExSite({ orsId: '001' })],
      [registrationServiceSite({ orsId: '004' })]
    )

    expect(matches.differentNumber).toEqual([
      {
        reEx: expect.objectContaining({ orsId: '001' }),
        registrationService: expect.objectContaining({ orsId: '004' }),
        decision: null,
        severalCandidates: false,
        formerName: false,
        differences: [],
        renumbering: 'free'
      }
    ])
    expect(matches.reExOnly).toEqual([])
    expect(matches.registrationServiceOnly).toEqual([])
  })

  test('Should flag a clash when a registration service only site keeps the number a renumbered site needs back, such as one added after the numbering bug', () => {
    const matches = matchOverseasSites(
      [reExSite({ orsId: '001' })],
      [
        registrationServiceSite({ orsId: '004' }),
        registrationServiceSite({ orsId: '001', ...indusRecycling })
      ]
    )

    expect(matches.differentNumber).toEqual([
      {
        reEx: expect.objectContaining({ orsId: '001' }),
        registrationService: expect.objectContaining({ orsId: '004' }),
        decision: null,
        severalCandidates: false,
        formerName: false,
        differences: [],
        renumbering: 'clash',
        holder: expect.objectContaining({
          orsId: '001',
          overseasReprocessorName: 'Indus Recycling'
        })
      }
    ])
    expect(matches.registrationServiceOnly).toEqual([
      {
        site: expect.objectContaining({ orsId: '001' }),
        nearMatches: expect.any(Array),
        numberNeededBy: [
          expect.objectContaining({
            orsId: '001',
            overseasReprocessorName: 'Bengal Steelworks'
          })
        ],
        numberAlsoHeldBy: []
      }
    ])
  })

  test('Should mark a chain when the site holding the number is itself renumbered to a free number', () => {
    const matches = matchOverseasSites(
      [
        reExSite({ orsId: '001' }),
        reExSite({ orsId: '002', ...indusRecycling })
      ],
      [
        registrationServiceSite({ orsId: '003' }),
        registrationServiceSite({ orsId: '001', ...indusRecycling })
      ]
    )

    expect(numberReturns(matches)).toEqual([
      {
        renumbering: 'chain',
        holder: expect.objectContaining({ orsId: '001' }),
        holderMovesTo: '002'
      },
      { renumbering: 'free' }
    ])
    expect(matches.registrationServiceOnly).toEqual([])
  })

  test('Should mark a swap when two sites trade numbers', () => {
    const matches = matchOverseasSites(
      [
        reExSite({ orsId: '001' }),
        reExSite({ orsId: '002', ...indusRecycling })
      ],
      [
        registrationServiceSite({ orsId: '002' }),
        registrationServiceSite({ orsId: '001', ...indusRecycling })
      ]
    )

    expect(numberReturns(matches)).toEqual([
      {
        renumbering: 'swap',
        holder: expect.objectContaining({ orsId: '001' }),
        holderMovesTo: '002'
      },
      {
        renumbering: 'swap',
        holder: expect.objectContaining({ orsId: '002' }),
        holderMovesTo: '001'
      }
    ])
  })

  test('Should mark a swap when three sites pass their numbers round', () => {
    const matches = matchOverseasSites(
      [
        reExSite({ orsId: '001' }),
        reExSite({ orsId: '002', ...indusRecycling }),
        reExSite({ orsId: '003', ...gangesMetals })
      ],
      [
        registrationServiceSite({ orsId: '002' }),
        registrationServiceSite({ orsId: '003', ...indusRecycling }),
        registrationServiceSite({ orsId: '001', ...gangesMetals })
      ]
    )

    expect(
      matches.differentNumber.map(({ renumbering }) => renumbering)
    ).toEqual(['swap', 'swap', 'swap'])
  })

  test('Should mark a chain that runs into a swap between two other sites as a chain, which only re-ex giving two sites one number can make', () => {
    const matches = matchOverseasSites(
      [
        reExSite({ orsId: '001' }),
        reExSite({ orsId: '002', ...indusRecycling }),
        reExSite({ orsId: '001', ...gangesMetals })
      ],
      [
        registrationServiceSite({ orsId: '009' }),
        registrationServiceSite({ orsId: '001', ...indusRecycling }),
        registrationServiceSite({ orsId: '002', ...gangesMetals })
      ]
    )

    expect(
      matches.differentNumber.map(({ reEx, renumbering }) => [
        reEx.overseasReprocessorName,
        renumbering
      ])
    ).toEqual([
      ['Bengal Steelworks', 'chain'],
      ['Ganges Metals', 'swap'],
      ['Indus Recycling', 'swap']
    ])
  })

  test('Should mark a chain that ends at a site keeping its number as blocked by that site, and the end of it as the clash', () => {
    const matches = matchOverseasSites(
      [
        reExSite({ orsId: '001' }),
        reExSite({ orsId: '002', ...indusRecycling })
      ],
      [
        registrationServiceSite({ orsId: '005' }),
        registrationServiceSite({ orsId: '001', ...indusRecycling }),
        registrationServiceSite({ orsId: '002', ...volgaFibres })
      ]
    )

    expect(numberReturns(matches)).toEqual([
      {
        renumbering: 'blocked',
        keptBy: expect.objectContaining(volgaFibres),
        keptNumber: '002'
      },
      {
        renumbering: 'clash',
        holder: expect.objectContaining(volgaFibres)
      }
    ])
  })

  test('Should treat the copies of a site edited between years as one site, so the copy left unpaired gives up the number with the copy that moves', () => {
    const matches = matchOverseasSites(
      [
        reExSite({ orsId: '001' }),
        reExSite({ orsId: '002', ...indusRecycling })
      ],
      [
        registrationServiceSite({ orsId: '003' }),
        registrationServiceSite({
          orsId: '001',
          year: 2027,
          ...indusRecycling
        }),
        registrationServiceSite({
          orsId: '001',
          year: 2028,
          ...indusRecycling,
          addressLine1: '4a Port Lane'
        })
      ]
    )

    expect(numberReturns(matches)).toEqual([
      {
        renumbering: 'chain',
        holder: expect.objectContaining({ addressLine1: '4 Port Lane' }),
        holderMovesTo: '002'
      },
      { renumbering: 'free' }
    ])
    expect(matches.registrationServiceOnly).toEqual([
      expect.objectContaining({
        site: expect.objectContaining({ addressLine1: '4a Port Lane' }),
        numberNeededBy: [],
        numberAlsoHeldBy: []
      })
    ])
  })

  test('Should flag a clash when the site holding the number pairs with a re-ex site that has none, since it has no number to move to', () => {
    const matches = matchOverseasSites(
      [
        reExSite({ orsId: '001' }),
        reExSite({ orsId: null, ...indusRecycling })
      ],
      [
        registrationServiceSite({ orsId: '004' }),
        registrationServiceSite({ orsId: '001', ...indusRecycling })
      ]
    )

    expect(numberReturns(matches)[0]).toEqual({
      renumbering: 'clash',
      holder: expect.objectContaining({ orsId: '001' })
    })
  })

  test('Should find nothing holding the number of a re-ex site that has none, even a registration service site with no number', () => {
    const matches = matchOverseasSites(
      [reExSite({ orsId: null })],
      [
        registrationServiceSite({ orsId: '004' }),
        registrationServiceSite({ orsId: null, ...indusRecycling })
      ]
    )

    expect(numberReturns(matches)).toEqual([{ renumbering: 'free' }])
    expect(matches.registrationServiceOnly).toEqual([
      expect.objectContaining({ numberNeededBy: [] })
    ])
  })

  test('Should prefer the pairing that keeps the number when two re-ex sites share the details', () => {
    const matches = matchOverseasSites(
      [reExSite({ orsId: '001' }), reExSite({ orsId: '002' })],
      [registrationServiceSite({ orsId: '002' })]
    )

    expect(matches.sameNumber).toEqual([
      {
        reEx: expect.objectContaining({ orsId: '002' }),
        registrationService: expect.objectContaining({ orsId: '002' }),
        decision: null,
        severalCandidates: true,
        formerName: false,
        differences: []
      }
    ])
    expect(matches.differentNumber).toEqual([])
    expect(matches.reExOnly).toEqual([
      {
        site: expect.objectContaining({ orsId: '001' }),
        nearMatches: [
          {
            reason: 'noConflictingDetails',
            site: expect.objectContaining({
              orsId: '002',
              overseasReprocessorName: 'Bengal Steelworks',
              addressLine1: '12 Mill Road'
            }),
            differences: [],
            pairedWith: expect.objectContaining({ orsId: '002' })
          }
        ],
        numberAlsoHeldBy: null
      }
    ])
  })

  test('Should collapse the same site on several applications into one', () => {
    const matches = matchOverseasSites(
      [reExSite()],
      [
        registrationServiceSite({ siteId: 1, year: 2027 }),
        registrationServiceSite({
          siteId: 7,
          year: 2028,
          applicationReference: null,
          applicationStatus: 'Started',
          accreditationNumber: null
        })
      ]
    )

    expect(matches.sameNumber).toHaveLength(1)
    expect(matches.sameNumber[0].registrationService.applications).toEqual([
      expect.objectContaining({ year: 2027, siteId: 1 }),
      {
        year: 2028,
        orsId: '001',
        applicationReference: null,
        applicationStatus: 'Started',
        accreditationNumber: null,
        siteId: 7,
        selected: true
      }
    ])
  })

  test('Should collapse copies of a site whose name differs only by a company form or whose country differs only by an alias', () => {
    const matches = matchOverseasSites(
      [reExSite({ destinationCountry: 'Turkey' })],
      [
        registrationServiceSite({
          siteId: 1,
          year: 2027,
          destinationCountry: 'Turkey'
        }),
        registrationServiceSite({
          siteId: 7,
          year: 2028,
          orsId: '005',
          overseasReprocessorName: 'Bengal Steelworks Pvt Ltd',
          destinationCountry: 'Türkiye'
        })
      ]
    )

    expect(matches.registrationServiceOnly).toEqual([])
    expect(matches.differentNumber).toEqual([])
    expect(matches.sameNumber).toEqual([
      expect.objectContaining({
        registrationService: expect.objectContaining({
          orsId: '005',
          applications: [
            expect.objectContaining({ year: 2027, orsId: '001' }),
            expect.objectContaining({ year: 2028, orsId: '005' })
          ]
        })
      })
    ])
  })

  test('Should keep apart two sites with the same details on one application, since an application holds each site once, and add a later copy to the one sharing its number', () => {
    const matches = matchOverseasSites(
      [reExSite({ orsId: '001' }), reExSite({ orsId: '002' })],
      [
        registrationServiceSite({ siteId: 1, orsId: '001' }),
        registrationServiceSite({ siteId: 2, orsId: '002' }),
        registrationServiceSite({
          siteId: 7,
          year: 2028,
          applicationReference: null,
          orsId: '002'
        })
      ]
    )

    expect(
      matches.sameNumber.map(({ reEx, registrationService }) => [
        reEx.orsId,
        registrationService.applications.map(({ siteId }) => siteId)
      ])
    ).toEqual([
      ['001', [1]],
      ['002', [2, 7]]
    ])
    expect(matches.differentNumber).toEqual([])
    expect(matches.reExOnly).toEqual([])
    expect(matches.registrationServiceOnly).toEqual([])
  })

  test('Should put a copy on the site that has held its number before the copies with no such site, whatever their order on the application', () => {
    const matches = matchOverseasSites(
      [reExSite({ orsId: '001' }), reExSite({ orsId: '002' })],
      [
        registrationServiceSite({ siteId: 1, orsId: '001' }),
        registrationServiceSite({ siteId: 2, orsId: '002' }),
        registrationServiceSite({
          siteId: 5,
          year: 2028,
          applicationReference: 'APP-2',
          orsId: '005'
        }),
        registrationServiceSite({
          siteId: 6,
          year: 2028,
          applicationReference: 'APP-2',
          orsId: '001'
        })
      ]
    )

    expect(
      matches.sameNumber.map(({ reEx, registrationService }) => [
        reEx.orsId,
        registrationService.applications.map(({ siteId }) => siteId)
      ])
    ).toEqual([
      ['001', [1, 6]],
      ['002', [2, 5]]
    ])
  })

  test('Should leave out applications that were refused or withdrawn, since no summary log will use their sites, but keep sites that were deselected or are still in progress', () => {
    const matches = matchOverseasSites(
      [reExSite({ orsId: '001' }), reExSite({ orsId: '002', ...gangesMetals })],
      [
        registrationServiceSite({
          orsId: '002',
          applicationStatus: 'Withdrawn',
          ...gangesMetals
        }),
        registrationServiceSite({
          orsId: '004',
          applicationReference: 'APP-2',
          applicationStatus: 'Started',
          selected: false
        }),
        registrationServiceSite({
          orsId: '001',
          year: 2028,
          applicationReference: 'APP-3',
          applicationStatus: 'Rejected'
        })
      ]
    )

    expect(matches.sameNumber).toEqual([])
    expect(matches.differentNumber).toEqual([
      expect.objectContaining({
        reEx: expect.objectContaining({ orsId: '001' }),
        registrationService: expect.objectContaining({
          orsId: '004',
          applications: [
            expect.objectContaining({
              applicationStatus: 'Started',
              selected: false
            })
          ]
        })
      })
    ])
    expect(matches.reExOnly).toEqual([
      expect.objectContaining({
        site: expect.objectContaining({ orsId: '002' })
      })
    ])
    expect(matches.registrationServiceOnly).toEqual([])
  })

  test('Should leave out a registration whose every application was refused or withdrawn', () => {
    const otherRegistration = { registrationNumber: 'R26ER5000490002ST' }
    const matches = matchOverseasSites(
      [reExSite(), reExSite(otherRegistration)],
      [
        registrationServiceSite(),
        registrationServiceSite({
          ...otherRegistration,
          applicationStatus: 'Withdrawn'
        })
      ]
    )

    expect(matches.sameNumber).toEqual([
      expect.objectContaining({
        reEx: expect.objectContaining({
          registrationNumber: 'R26ER5000490001ST'
        })
      })
    ])
    expect(matches.reExOnly).toEqual([])
  })

  test('Should leave out applications that were refused or withdrawn whatever the casing of their status', () => {
    const matches = matchOverseasSites(
      [reExSite({ orsId: '001' }), reExSite({ orsId: '002', ...gangesMetals })],
      [
        registrationServiceSite({
          orsId: '001',
          applicationStatus: 'REJECTED'
        }),
        registrationServiceSite({
          orsId: '002',
          applicationStatus: 'withdrawn',
          ...gangesMetals
        }),
        registrationServiceSite({
          orsId: '003',
          year: 2028,
          applicationReference: 'APP-2',
          ...indusRecycling
        })
      ]
    )

    expect(matches.sameNumber).toEqual([])
    expect(matches.differentNumber).toEqual([])
    expect(matches.reExOnly.map(({ site }) => site.orsId)).toEqual([
      '001',
      '002'
    ])
  })

  test('Should count only the application listed last in a year when a registration has two live applications that year and neither was approved', () => {
    const matches = matchOverseasSites(
      [reExSite({ orsId: '001' })],
      [
        registrationServiceSite({
          orsId: '001',
          applicationStatus: 'Submitted',
          accreditationNumber: null
        }),
        registrationServiceSite({
          orsId: '002',
          applicationReference: 'APP-2',
          applicationStatus: 'Started',
          ...gangesMetals
        })
      ]
    )

    expect(matches.sameNumber).toEqual([])
    expect(matches.differentNumber).toEqual([])
    expect(matches.reExOnly.map(({ site }) => site.orsId)).toEqual(['001'])
    expect(matches.registrationServiceOnly).toEqual([
      expect.objectContaining({
        site: expect.objectContaining({
          orsId: '002',
          applications: [
            expect.objectContaining({ applicationReference: 'APP-2' })
          ]
        })
      })
    ])
  })

  test('Should count the live application when a withdrawn application is listed after it in the same year', () => {
    const matches = matchOverseasSites(
      [reExSite({ orsId: '001' })],
      [
        registrationServiceSite({ orsId: '001' }),
        registrationServiceSite({
          orsId: '002',
          applicationReference: 'APP-2',
          applicationStatus: 'Withdrawn',
          ...gangesMetals
        })
      ]
    )

    expect(matches.sameNumber).toEqual([
      expect.objectContaining({
        registrationService: expect.objectContaining({
          orsId: '001',
          applications: [
            expect.objectContaining({ applicationReference: 'APP-1' })
          ]
        })
      })
    ])
    expect(matches.reExOnly).toEqual([])
    expect(matches.registrationServiceOnly).toEqual([])
  })

  test('Should count both the approved application and a newer live one in the same year, since a summary log can use either', () => {
    const matches = matchOverseasSites(
      [reExSite({ orsId: '001' })],
      [
        registrationServiceSite({ orsId: '001' }),
        registrationServiceSite({
          orsId: '002',
          applicationReference: 'APP-2',
          applicationStatus: 'Started',
          accreditationNumber: null,
          ...gangesMetals
        })
      ]
    )

    expect(matches.sameNumber).toEqual([
      expect.objectContaining({
        registrationService: expect.objectContaining({ orsId: '001' })
      })
    ])
    expect(matches.reExOnly).toEqual([])
    expect(matches.registrationServiceOnly).toEqual([
      expect.objectContaining({
        site: expect.objectContaining({ orsId: '002' })
      })
    ])
  })

  test('Should show the number on the live application, and mark that the site holds several numbers, when the approved application in the same year numbers it differently', () => {
    const matches = matchOverseasSites(
      [reExSite({ orsId: '005' })],
      [
        registrationServiceSite({ orsId: '001' }),
        registrationServiceSite({
          orsId: '005',
          applicationReference: 'APP-2',
          applicationStatus: 'Started',
          accreditationNumber: null
        })
      ]
    )

    expect(
      matches.sameNumber.map(({ registrationService }) => [
        registrationService.orsId,
        registrationService.applications.map(({ orsId }) => orsId),
        registrationService.severalNumbers
      ])
    ).toEqual([['005', ['001', '005'], true]])
  })

  test('Should not mark a site as holding several numbers when its applications in its latest year agree, whatever earlier years held', () => {
    const matches = matchOverseasSites(
      [reExSite({ orsId: '005' })],
      [
        registrationServiceSite({ year: 2026, orsId: '001' }),
        registrationServiceSite({ orsId: '005' }),
        registrationServiceSite({
          orsId: '005',
          applicationReference: 'APP-2',
          applicationStatus: 'Started',
          accreditationNumber: null
        })
      ]
    )

    expect(
      matches.sameNumber.map(({ registrationService }) => [
        registrationService.applications.map(({ year, orsId }) => [
          year,
          orsId
        ]),
        registrationService.severalNumbers
      ])
    ).toEqual([
      [
        [
          [2026, '001'],
          [2027, '005'],
          [2027, '005']
        ],
        false
      ]
    ])
  })

  test('Should count the approved application when a newer one in the same year was refused', () => {
    const matches = matchOverseasSites(
      [reExSite({ orsId: '001' })],
      [
        registrationServiceSite({ orsId: '001' }),
        registrationServiceSite({
          orsId: '002',
          applicationReference: 'APP-2',
          applicationStatus: 'Rejected',
          accreditationNumber: null,
          ...gangesMetals
        })
      ]
    )

    expect(matches.sameNumber).toEqual([
      expect.objectContaining({
        registrationService: expect.objectContaining({
          orsId: '001',
          applications: [
            expect.objectContaining({ applicationReference: 'APP-1' })
          ]
        })
      })
    ])
    expect(matches.registrationServiceOnly).toEqual([])
  })

  test('Should count an approved application that is no longer live only when it has an accreditation number', () => {
    const matches = matchOverseasSites(
      [reExSite({ orsId: '001' })],
      [
        registrationServiceSite({ orsId: '001', accreditationNumber: ' ' }),
        registrationServiceSite({
          orsId: '002',
          applicationReference: 'APP-2',
          applicationStatus: 'Started',
          accreditationNumber: null,
          ...gangesMetals
        })
      ]
    )

    expect(matches.sameNumber).toEqual([])
    expect(matches.reExOnly.map(({ site }) => site.orsId)).toEqual(['001'])
    expect(
      matches.registrationServiceOnly.map(({ site }) => site.orsId)
    ).toEqual(['002'])
  })

  test('Should count only the approved application listed last when a year has two, besides the live one', () => {
    const matches = matchOverseasSites(
      [reExSite({ orsId: '001' })],
      [
        registrationServiceSite({ orsId: '001' }),
        registrationServiceSite({
          orsId: '002',
          applicationReference: 'APP-2',
          ...gangesMetals
        }),
        registrationServiceSite({
          orsId: '003',
          applicationReference: 'APP-3',
          applicationStatus: 'Started',
          accreditationNumber: null,
          ...indusRecycling
        })
      ]
    )

    expect(matches.sameNumber).toEqual([])
    expect(matches.reExOnly.map(({ site }) => site.orsId)).toEqual(['001'])
    expect(
      matches.registrationServiceOnly.map(({ site }) => site.orsId)
    ).toEqual(['002', '003'])
  })

  test("Should take a registration's live application from its own order, whatever another registration lists last", () => {
    const otherRegistration = { registrationNumber: 'R26ER5000490002ST' }
    const matches = matchOverseasSites(
      [reExSite({ orsId: '005' })],
      [
        registrationServiceSite({ orsId: '001' }),
        registrationServiceSite({ applicationReference: null, orsId: '005' }),
        registrationServiceSite({ ...otherRegistration })
      ]
    )

    expect(
      matches.sameNumber.map(({ registrationService }) => [
        registrationService.orsId,
        registrationService.applications.map(({ orsId }) => orsId)
      ])
    ).toEqual([['005', ['005']]])
  })

  test('Should collapse a site renumbered between applications into one, with the number on its latest application', () => {
    const matches = matchOverseasSites(
      [reExSite({ orsId: '002' })],
      [
        registrationServiceSite({ siteId: 7, year: 2028, orsId: '003' }),
        registrationServiceSite({ siteId: 1, year: 2027, orsId: '001' })
      ]
    )

    expect(matches.differentNumber).toEqual([
      expect.objectContaining({
        registrationService: expect.objectContaining({
          orsId: '003',
          applications: [
            expect.objectContaining({ year: 2028, orsId: '003' }),
            expect.objectContaining({ year: 2027, orsId: '001' })
          ]
        })
      })
    ])
    expect(matches.registrationServiceOnly).toEqual([])
  })

  test("Should count a site as keeping re-ex's number when any of its applications carries it", () => {
    const matches = matchOverseasSites(
      [reExSite({ orsId: '001' })],
      [
        registrationServiceSite({ year: 2027, orsId: '001' }),
        registrationServiceSite({ year: 2028, orsId: '004' })
      ]
    )

    expect(matches.sameNumber).toHaveLength(1)
    expect(matches.differentNumber).toEqual([])
  })

  test('Should flag a clash with a site that held the number on an earlier application', () => {
    const matches = matchOverseasSites(
      [reExSite({ orsId: '001' })],
      [
        registrationServiceSite({ orsId: '005' }),
        registrationServiceSite({
          year: 2027,
          orsId: '001',
          ...indusRecycling
        }),
        registrationServiceSite({ year: 2028, orsId: '006', ...indusRecycling })
      ]
    )

    expect(numberReturns(matches)).toEqual([
      {
        renumbering: 'clash',
        holder: expect.objectContaining(indusRecycling)
      }
    ])
    expect(matches.registrationServiceOnly).toEqual([
      {
        site: expect.objectContaining({ orsId: '006' }),
        nearMatches: [
          expect.objectContaining({
            reason: 'sameOrsId',
            site: expect.objectContaining({ orsId: '001' })
          })
        ],
        numberNeededBy: [expect.objectContaining({ orsId: '001' })],
        numberAlsoHeldBy: []
      }
    ])
  })

  test('Should flag a clash with the site holding the number on its latest application, ahead of a renumbered site that held it on an earlier one', () => {
    const matches = matchOverseasSites(
      [reExSite({ orsId: '002' }), reExSite({ orsId: '001', ...gangesMetals })],
      [
        registrationServiceSite({ year: 2027, orsId: '001' }),
        registrationServiceSite({ year: 2028, orsId: '005' }),
        registrationServiceSite({
          year: 2028,
          orsId: '001',
          ...indusRecycling
        }),
        registrationServiceSite({ year: 2028, orsId: '007', ...gangesMetals })
      ]
    )

    expect(numberReturns(matches)).toEqual([
      { renumbering: 'clash', holder: expect.objectContaining(indusRecycling) },
      { renumbering: 'free' }
    ])
    expect(matches.registrationServiceOnly).toEqual([
      {
        site: expect.objectContaining(indusRecycling),
        nearMatches: [
          expect.objectContaining({
            reason: 'sameOrsId',
            site: expect.objectContaining({ orsId: '001' })
          })
        ],
        numberNeededBy: [expect.objectContaining({ orsId: '001' })],
        numberAlsoHeldBy: []
      }
    ])
  })

  test('Should mark a chain when the site holding the number on an earlier application moves to a free number', () => {
    const matches = matchOverseasSites(
      [
        reExSite({ orsId: '001' }),
        reExSite({ orsId: '002', ...indusRecycling })
      ],
      [
        registrationServiceSite({ orsId: '005' }),
        registrationServiceSite({
          year: 2027,
          orsId: '001',
          ...indusRecycling
        }),
        registrationServiceSite({ year: 2028, orsId: '003', ...indusRecycling })
      ]
    )

    expect(numberReturns(matches)).toEqual([
      {
        renumbering: 'chain',
        holder: expect.objectContaining(indusRecycling),
        holderMovesTo: '002'
      },
      { renumbering: 'free' }
    ])
  })

  test('Should mark a chain as blocked, not a swap, when it reaches a number the first site held only before another site took it', () => {
    const matches = matchOverseasSites(
      [
        reExSite({ orsId: '001' }),
        reExSite({ orsId: '003', ...indusRecycling })
      ],
      [
        registrationServiceSite({ year: 2027, orsId: '003' }),
        registrationServiceSite({ year: 2028, orsId: '005' }),
        registrationServiceSite({
          year: 2028,
          orsId: '001',
          ...indusRecycling
        }),
        registrationServiceSite({ year: 2028, orsId: '003', ...gangesMetals })
      ]
    )

    expect(numberReturns(matches)).toEqual([
      {
        renumbering: 'blocked',
        keptBy: expect.objectContaining(gangesMetals),
        keptNumber: '003'
      },
      { renumbering: 'clash', holder: expect.objectContaining(gangesMetals) }
    ])
  })

  test('Should mark a swap when the numbers come back round to any number the first site has held', () => {
    const matches = matchOverseasSites(
      [
        reExSite({ orsId: '001' }),
        reExSite({ orsId: '002', ...indusRecycling })
      ],
      [
        registrationServiceSite({ year: 2027, orsId: '004' }),
        registrationServiceSite({ year: 2028, orsId: '002' }),
        registrationServiceSite({ orsId: '001', ...indusRecycling })
      ]
    )

    expect(
      matches.differentNumber.map(({ renumbering }) => renumbering)
    ).toEqual(['swap', 'swap'])
  })

  test('Should collapse sites with neither a name nor an address line 1 only where their numbers agree, having nothing else to go on', () => {
    const noDetails = { overseasReprocessorName: null, addressLine1: null }
    const matches = matchOverseasSites(
      [],
      [
        registrationServiceSite({ year: 2027, orsId: '001', ...noDetails }),
        registrationServiceSite({ year: 2028, orsId: '001', ...noDetails }),
        registrationServiceSite({ year: 2028, orsId: '002', ...noDetails }),
        registrationServiceSite({ year: 2027, orsId: null, ...noDetails }),
        registrationServiceSite({ year: 2028, orsId: null, ...noDetails })
      ]
    )

    expect(
      matches.registrationServiceOnly.map(({ site }) => [
        site.orsId,
        site.applications.length
      ])
    ).toEqual([
      ['001', 2],
      ['002', 1],
      [null, 1],
      [null, 1]
    ])
  })

  test('Should keep apart the same site held under two registrations', () => {
    const otherRegistration = {
      orgId: 500031,
      registrationNumber: 'R26ER5000310001AL'
    }
    const matches = matchOverseasSites(
      [reExSite(), reExSite(otherRegistration)],
      [registrationServiceSite(), registrationServiceSite(otherRegistration)]
    )

    expect(
      matches.sameNumber.map(
        ({ registrationService }) => registrationService.registrationNumber
      )
    ).toEqual(['R26ER5000310001AL', 'R26ER5000490001ST'])
  })

  test('Should keep apart two versions of a site when the operator edited its details on one application', () => {
    const matches = matchOverseasSites(
      [reExSite()],
      [
        registrationServiceSite({ year: 2027 }),
        registrationServiceSite({
          year: 2028,
          overseasReprocessorName: 'Bengal Steel Mills'
        })
      ]
    )

    expect(matches.sameNumber).toHaveLength(1)
    expect(matches.registrationServiceOnly).toEqual([
      {
        site: expect.objectContaining({
          orsId: '001',
          overseasReprocessorName: 'Bengal Steel Mills'
        }),
        nearMatches: [
          {
            reason: 'sameAddressLine1',
            site: expect.objectContaining({
              orsId: '001',
              overseasReprocessorName: 'Bengal Steelworks',
              addressLine1: '12 Mill Road'
            }),
            differences: ['overseasReprocessorName'],
            pairedWith: expect.objectContaining({
              orsId: '001',
              overseasReprocessorName: 'Bengal Steelworks'
            })
          }
        ],
        numberNeededBy: [],
        numberAlsoHeldBy: []
      }
    ])
  })

  test("Should never pair sites on the number alone, since both services number each registration's sites from 001, but ask a person to check the site holding the same number", () => {
    const matches = matchOverseasSites(
      [reExSite({ orsId: '003' })],
      [registrationServiceSite({ orsId: '003', ...indusRecycling })]
    )

    expect(matches.sameNumber).toEqual([])
    expect(matches.differentNumber).toEqual([])
    const differences = [
      'overseasReprocessorName',
      'addressLine1',
      'cityOrTown'
    ]
    expect(matches.reExOnly).toEqual([
      {
        site: expect.objectContaining({ orsId: '003' }),
        nearMatches: [
          {
            reason: 'sameOrsId',
            site: expect.objectContaining(indusRecycling),
            differences,
            pairedWith: null
          }
        ],
        numberAlsoHeldBy: expect.objectContaining(indusRecycling)
      }
    ])
    expect(matches.registrationServiceOnly).toEqual([
      {
        site: expect.objectContaining({ orsId: '003' }),
        nearMatches: [
          {
            reason: 'sameOrsId',
            site: expect.objectContaining({
              overseasReprocessorName: 'Bengal Steelworks'
            }),
            differences,
            pairedWith: null
          }
        ],
        numberNeededBy: [],
        numberAlsoHeldBy: [expect.objectContaining({ orsId: '003' })]
      }
    ])
  })

  test('Should ask a person to check a re-ex-only site whose number a registration service site held on an earlier application', () => {
    const matches = matchOverseasSites(
      [reExSite({ orsId: '003' })],
      [
        registrationServiceSite({
          year: 2027,
          orsId: '003',
          ...indusRecycling
        }),
        registrationServiceSite({ year: 2028, orsId: '006', ...indusRecycling })
      ]
    )

    expect(matches.reExOnly).toEqual([
      expect.objectContaining({
        numberAlsoHeldBy: expect.objectContaining({ orsId: '006' })
      })
    ])
    expect(matches.registrationServiceOnly).toEqual([
      expect.objectContaining({
        numberNeededBy: [],
        numberAlsoHeldBy: [expect.objectContaining({ orsId: '003' })]
      })
    ])
  })

  test('Should list apart the renumbered sites that need a number back and the re-ex-only sites that also hold one', () => {
    const matches = matchOverseasSites(
      [reExSite({ orsId: '001' }), reExSite({ orsId: '003', ...volgaFibres })],
      [
        registrationServiceSite({ orsId: '005' }),
        registrationServiceSite({
          year: 2027,
          orsId: '001',
          ...indusRecycling
        }),
        registrationServiceSite({ year: 2028, orsId: '003', ...indusRecycling })
      ]
    )

    expect(matches.registrationServiceOnly).toEqual([
      expect.objectContaining({
        numberNeededBy: [expect.objectContaining({ orsId: '001' })],
        numberAlsoHeldBy: [expect.objectContaining({ orsId: '003' })]
      })
    ])
  })

  test('Should not flag a re-ex-only site whose number is held by a site moving to another number', () => {
    const matches = matchOverseasSites(
      [
        reExSite({ orsId: '001', ...gangesMetals }),
        reExSite({ orsId: '002', ...indusRecycling })
      ],
      [registrationServiceSite({ orsId: '001', ...indusRecycling })]
    )

    expect(numberReturns(matches)).toEqual([{ renumbering: 'free' }])
    expect(matches.reExOnly).toEqual([
      expect.objectContaining({
        site: expect.objectContaining(gangesMetals),
        numberAlsoHeldBy: null
      })
    ])
  })

  test('Should not flag a re-ex-only site whose number is held by a site whose own move meets a clash, since that site moves once the clash is settled', () => {
    const matches = matchOverseasSites(
      [
        reExSite({ orsId: '001', ...gangesMetals }),
        reExSite({ orsId: '002', ...indusRecycling })
      ],
      [
        registrationServiceSite({ orsId: '001', ...indusRecycling }),
        registrationServiceSite({ orsId: '002', ...volgaFibres })
      ]
    )

    expect(numberReturns(matches)).toEqual([
      {
        renumbering: 'clash',
        holder: expect.objectContaining(volgaFibres)
      }
    ])
    expect(matches.reExOnly).toEqual([
      expect.objectContaining({
        site: expect.objectContaining(gangesMetals),
        numberAlsoHeldBy: null
      })
    ])
  })

  test('Should not flag a re-ex-only site with no number', () => {
    const matches = matchOverseasSites(
      [reExSite({ orsId: null, ...gangesMetals })],
      [registrationServiceSite({ orsId: null })]
    )

    expect(matches.reExOnly).toEqual([
      expect.objectContaining({ numberAlsoHeldBy: null })
    ])
    expect(matches.registrationServiceOnly).toEqual([
      expect.objectContaining({ numberNeededBy: [] })
    ])
  })

  test("Should pair a registration service site with no number with the re-ex site whose details it shares, as needing re-ex's number", () => {
    const matches = matchOverseasSites(
      [reExSite()],
      [registrationServiceSite({ orsId: null })]
    )

    expect(matches.sameNumber).toEqual([])
    expect(matches.differentNumber).toEqual([
      {
        reEx: expect.objectContaining({ orsId: '001' }),
        registrationService: expect.objectContaining({ orsId: null }),
        decision: null,
        severalCandidates: false,
        formerName: false,
        differences: [],
        renumbering: 'free'
      }
    ])
    expect(matches.reExOnly).toEqual([])
    expect(matches.registrationServiceOnly).toEqual([])
  })

  test('Should pair sites that both have no number as needing a number, not as keeping one', () => {
    const matches = matchOverseasSites(
      [reExSite({ orsId: null })],
      [registrationServiceSite({ orsId: null })]
    )

    expect(matches.sameNumber).toEqual([])
    expect(numberReturns(matches)).toEqual([{ renumbering: 'free' }])
  })

  test("Should collapse a copy with no number into the copy with re-ex's number, so the site keeps it", () => {
    const matches = matchOverseasSites(
      [reExSite({ orsId: '001' })],
      [
        registrationServiceSite({ siteId: 1, year: 2027, orsId: '001' }),
        registrationServiceSite({ siteId: 2, year: 2028, orsId: null })
      ]
    )

    expect(matches.sameNumber).toEqual([
      {
        reEx: expect.objectContaining({ orsId: '001' }),
        registrationService: expect.objectContaining({
          applications: [
            expect.objectContaining({ siteId: 1 }),
            expect.objectContaining({ siteId: 2 })
          ]
        }),
        decision: null,
        severalCandidates: false,
        formerName: false,
        differences: []
      }
    ])
    expect(matches.differentNumber).toEqual([])
    expect(matches.registrationServiceOnly).toEqual([])
  })

  test('Should flag a clash when a site with no number needs back a number another site keeps', () => {
    const matches = matchOverseasSites(
      [reExSite({ orsId: '001' })],
      [
        registrationServiceSite({ orsId: null }),
        registrationServiceSite({ orsId: '001', ...indusRecycling })
      ]
    )

    expect(numberReturns(matches)).toEqual([
      {
        renumbering: 'clash',
        holder: expect.objectContaining(indusRecycling)
      }
    ])
    expect(matches.registrationServiceOnly).toEqual([
      {
        site: expect.objectContaining(indusRecycling),
        nearMatches: [
          expect.objectContaining({
            reason: 'sameOrsId',
            site: expect.objectContaining({ orsId: '001' })
          })
        ],
        numberNeededBy: [expect.objectContaining({ orsId: '001' })],
        numberAlsoHeldBy: []
      }
    ])
  })

  test('Should mark a chain, never a swap, when a site with no number needs back a number whose holder moves on, since it has no number to pass round', () => {
    const matches = matchOverseasSites(
      [
        reExSite({ orsId: '001' }),
        reExSite({ orsId: '002', ...indusRecycling })
      ],
      [
        registrationServiceSite({ orsId: null }),
        registrationServiceSite({ orsId: '001', ...indusRecycling })
      ]
    )

    expect(numberReturns(matches)).toEqual([
      {
        renumbering: 'chain',
        holder: expect.objectContaining(indusRecycling),
        holderMovesTo: '002'
      },
      { renumbering: 'free' }
    ])
  })

  test('Should mark a site with no number as blocked when its chain ends at a site keeping a number it held on an earlier application', () => {
    const matches = matchOverseasSites(
      [
        reExSite({ orsId: '001' }),
        reExSite({ orsId: '002', ...indusRecycling })
      ],
      [
        registrationServiceSite({ orsId: null }),
        registrationServiceSite({ orsId: '001', ...indusRecycling }),
        registrationServiceSite({ year: 2027, orsId: '002', ...volgaFibres }),
        registrationServiceSite({ year: 2028, orsId: '007', ...volgaFibres })
      ]
    )

    expect(numberReturns(matches)).toEqual([
      {
        renumbering: 'blocked',
        keptBy: expect.objectContaining(volgaFibres),
        keptNumber: '002'
      },
      {
        renumbering: 'clash',
        holder: expect.objectContaining(volgaFibres)
      }
    ])
  })

  test('Should follow the move of the site it names as holding a number, when two sites have held that number', () => {
    const matches = matchOverseasSites(
      [
        reExSite({ orsId: '001', ...gangesMetals }),
        reExSite({ orsId: '002' }),
        reExSite({ orsId: '003', ...indusRecycling })
      ],
      [
        registrationServiceSite({ orsId: '005', ...gangesMetals }),
        registrationServiceSite({ year: 2027, orsId: '001' }),
        registrationServiceSite({ year: 2028, orsId: '008' }),
        registrationServiceSite({
          year: 2027,
          orsId: '001',
          ...indusRecycling
        }),
        registrationServiceSite({ year: 2028, orsId: '009', ...indusRecycling })
      ]
    )

    const [toGanges] = matches.differentNumber
    expect(toGanges).toEqual(
      expect.objectContaining({ reEx: expect.objectContaining(gangesMetals) })
    )
    expect(toGanges.renumbering).toBe('chain')
    expect(
      toGanges.renumbering === 'chain' && [
        toGanges.holder.overseasReprocessorName,
        toGanges.holderMovesTo
      ]
    ).toEqual(['Bengal Steelworks', '002'])
  })

  test('Should flag a site whose name or first address line alone was kept for a person', () => {
    const matches = matchOverseasSites(
      [
        reExSite({ orsId: '001' }),
        reExSite({ orsId: '002', ...indusRecycling })
      ],
      [
        registrationServiceSite({
          orsId: '007',
          overseasReprocessorName: 'Bengal Steelworks 2'
        }),
        registrationServiceSite({
          orsId: '008',
          ...indusRecycling,
          addressLine1: '4 Port Lane East'
        })
      ]
    )

    expect(matches.reExOnly).toEqual([
      {
        site: expect.objectContaining({ orsId: '001' }),
        nearMatches: [
          {
            reason: 'sameAddressLine1',
            site: expect.objectContaining({
              orsId: '007',
              overseasReprocessorName: 'Bengal Steelworks 2',
              addressLine1: '12 Mill Road'
            }),
            differences: ['overseasReprocessorName'],
            pairedWith: null
          }
        ],
        numberAlsoHeldBy: null
      },
      {
        site: expect.objectContaining({ orsId: '002' }),
        nearMatches: [
          {
            reason: 'sameName',
            site: expect.objectContaining({
              orsId: '008',
              overseasReprocessorName: 'Indus Recycling',
              addressLine1: '4 Port Lane East'
            }),
            differences: ['addressLine1'],
            pairedWith: null
          }
        ],
        numberAlsoHeldBy: null
      }
    ])
  })

  test('Should list a site removed for the new year as re-ex only, and a site added as registration service only', () => {
    const matches = matchOverseasSites(
      [
        reExSite({
          orsId: '002',
          overseasReprocessorName: 'Andes Paper',
          destinationCountry: 'Chile',
          addressLine1: '1 Calle Uno'
        })
      ],
      [
        registrationServiceSite({
          orsId: '101',
          overseasReprocessorName: 'Delta Metals',
          destinationCountry: 'Vietnam',
          addressLine1: null
        })
      ]
    )

    expect(matches.reExOnly).toEqual([
      {
        site: expect.objectContaining({ orsId: '002' }),
        nearMatches: [],
        numberAlsoHeldBy: null
      }
    ])
    expect(matches.registrationServiceOnly).toEqual([
      {
        site: expect.objectContaining({ orsId: '101' }),
        nearMatches: [],
        numberNeededBy: [],
        numberAlsoHeldBy: []
      }
    ])
  })

  test('Should match only within a registration, since two registrations can hold the same number for different sites', () => {
    const otherRegistration = {
      orgId: 500031,
      registrationNumber: 'R26ER5000310001AL'
    }
    const matches = matchOverseasSites(
      [reExSite(), reExSite({ ...otherRegistration, ...indusRecycling })],
      [
        registrationServiceSite({ ...otherRegistration }),
        registrationServiceSite({ orsId: '009', ...volgaFibres })
      ]
    )

    expect(matches.sameNumber).toEqual([])
    expect(matches.reExOnly).toEqual([
      expect.objectContaining({
        site: expect.objectContaining({
          registrationNumber: 'R26ER5000310001AL'
        })
      }),
      {
        site: expect.objectContaining({
          registrationNumber: 'R26ER5000490001ST'
        }),
        nearMatches: [],
        numberAlsoHeldBy: null
      }
    ])
    expect(matches.registrationServiceOnly).toHaveLength(2)
  })

  test('Should leave out a registered-only exporter, which the registration service holds nothing for, since its sites will get the right number when it applies', () => {
    const matches = matchOverseasSites(
      [
        reExSite({ orsId: '001' }),
        reExSite({ orsId: '002', ...indusRecycling })
      ],
      []
    )

    expect(matches.reExOnly).toEqual([])
  })

  test('Should list every site of a registration re-ex holds no sites for as registration service only, those with no number last', () => {
    const matches = matchOverseasSites(
      [],
      [
        registrationServiceSite({ orsId: null, ...gangesMetals }),
        registrationServiceSite({ orsId: '002' }),
        registrationServiceSite({ orsId: null, ...volgaFibres }),
        registrationServiceSite({ orsId: '001', ...indusRecycling })
      ]
    )

    expect(
      matches.registrationServiceOnly.map(({ site, nearMatches }) => [
        site.orsId,
        nearMatches
      ])
    ).toEqual([
      ['001', []],
      ['002', []],
      [null, []],
      [null, []]
    ])
  })

  describe("A person's decision", () => {
    const renamed = reExSite({ overseasReprocessorName: 'Acme Recycling' })

    test('Should pair the sites a person decided are one, though the rules would not, with no checks', () => {
      const copy = registrationServiceSite()
      const decision = decisionOn(renamed, [copy])

      const matches = matchOverseasSites([renamed], [copy], [decision])

      expect(matches.sameNumber).toEqual([
        {
          reEx: renamed,
          registrationService: expect.objectContaining({
            overseasReprocessorName: 'Bengal Steelworks',
            orsId: '001'
          }),
          decision,
          severalCandidates: false,
          formerName: false,
          differences: []
        }
      ])
      expect(matches.reExOnly).toEqual([])
      expect(matches.registrationServiceOnly).toEqual([])
    })

    test('Should leave a decided pair whose address differs with no differences to check, since a person judged it', () => {
      const site = reExSite()
      const copy = registrationServiceSite({ addressLine1: '14 Mill Road' })
      const decision = decisionOn(site, [copy])

      const matches = matchOverseasSites([site], [copy], [decision])

      expect(
        matches.sameNumber.map(({ decision, differences }) => ({
          decision,
          differences
        }))
      ).toEqual([{ decision, differences: [] }])
    })

    test('Should pair decided sites before the rules, so the rules cannot give a decided copy to another site', () => {
      const lookalike = reExSite({ orsId: '002' })
      const copy = registrationServiceSite()

      const matches = matchOverseasSites(
        [renamed, lookalike],
        [copy],
        [decisionOn(renamed, [copy])]
      )

      expect(matches.sameNumber.map(({ reEx }) => reEx)).toEqual([renamed])
      expect(matches.reExOnly).toEqual([
        expect.objectContaining({
          site: lookalike,
          nearMatches: [expect.objectContaining({ pairedWith: renamed })]
        })
      ])
    })

    test('Should not count a decided site as another candidate for a pair the rules make', () => {
      const lookalike = reExSite({ orsId: '002', addressLine1: null })
      const decidedCopy = registrationServiceSite()
      const otherCopy = registrationServiceSite({
        siteId: 2,
        orsId: '002',
        addressLine1: '14 Mill Road'
      })

      const matches = matchOverseasSites(
        [renamed, lookalike],
        [decidedCopy, otherCopy],
        [decisionOn(renamed, [decidedCopy])]
      )

      expect(matches.sameNumber).toEqual([
        expect.objectContaining({ reEx: renamed }),
        expect.objectContaining({ reEx: lookalike, severalCandidates: false })
      ])
    })

    test('Should make the decided copies one site, though their details differ, with each application', () => {
      const earlier = registrationServiceSite({
        year: 2026,
        applicationReference: 'APP-0',
        orsId: '003',
        addressLine1: '12 Mill Rd'
      })
      const later = registrationServiceSite({ orsId: '004' })

      const matches = matchOverseasSites(
        [renamed],
        [earlier, later],
        [decisionOn(renamed, [earlier, later])]
      )

      expect(matches.differentNumber).toEqual([
        expect.objectContaining({
          reEx: renamed,
          registrationService: expect.objectContaining({
            orsId: '004',
            applications: [
              expect.objectContaining({ year: 2026, orsId: '003' }),
              expect.objectContaining({ year: 2027, orsId: '004' })
            ]
          }),
          renumbering: 'free'
        })
      ])
      expect(matches.registrationServiceOnly).toEqual([])
    })

    test('Should pair a decided copy on an application a summary log cannot use', () => {
      const withdrawn = registrationServiceSite({
        applicationStatus: 'Withdrawn'
      })

      const matches = matchOverseasSites(
        [renamed],
        [withdrawn],
        [decisionOn(renamed, [withdrawn])]
      )

      expect(matches.sameNumber).toEqual([
        expect.objectContaining({ reEx: renamed })
      ])
    })

    test('Should work out how a decided pair takes its number back', () => {
      const decided = reExSite({
        orsId: '002',
        overseasReprocessorName: 'Acme Recycling'
      })
      const copy = registrationServiceSite({ orsId: '005' })
      const holder = registrationServiceSite({
        siteId: 2,
        orsId: '002',
        ...indusRecycling
      })

      const matches = matchOverseasSites(
        [decided],
        [copy, holder],
        [decisionOn(decided, [copy])]
      )

      expect(numberReturns(matches)).toEqual([
        {
          renumbering: 'clash',
          holder: expect.objectContaining(indusRecycling)
        }
      ])
      expect(matches.registrationServiceOnly).toEqual([
        expect.objectContaining({
          site: expect.objectContaining(indusRecycling),
          numberNeededBy: [decided]
        })
      ])
    })

    test('Should show a site decided to have no counterpart as such, and offer it to no registration service site', () => {
      const site = reExSite()
      const decision = decisionOn(site, [])

      const matches = matchOverseasSites(
        [site],
        [registrationServiceSite({ orsId: '004' })],
        [decision]
      )

      expect(matches.noCounterpart).toEqual([
        { site, decision, numberAlsoHeldBy: null }
      ])
      expect(matches.reExOnly).toEqual([])
      expect(matches.sameNumber).toEqual([])
      expect(matches.differentNumber).toEqual([])
      expect(matches.registrationServiceOnly).toEqual([
        expect.objectContaining({ nearMatches: [] })
      ])
    })

    test('Should say which registration service site keeps the number of a site decided to have no counterpart', () => {
      const site = reExSite()

      const matches = matchOverseasSites(
        [site],
        [registrationServiceSite(indusRecycling)],
        [decisionOn(site, [])]
      )

      expect(matches.noCounterpart).toEqual([
        expect.objectContaining({
          numberAlsoHeldBy: expect.objectContaining(indusRecycling)
        })
      ])
      expect(matches.registrationServiceOnly).toEqual([
        expect.objectContaining({ numberAlsoHeldBy: [site] })
      ])
    })
  })

  describe('Candidates', () => {
    /**
     * Each candidate's ORS ID, what it shares, how many fields agree and the
     * ORS ID of the site it is paired with.
     *
     * @param {OverseasSiteMatches} matches
     * @param {OverseasSiteRow} site
     */
    const candidatesOf = (matches, site) =>
      matches.candidates
        .get(site)
        ?.map(({ site: candidate, reason, agreeingFields, pairing }) => ({
          orsId: candidate.orsId,
          reason,
          agreeingFields,
          pairedWith: pairing?.site.orsId ?? null
        }))

    test('Should list every registration service site in the registration as a candidate, with what it shares and the fields that agree', () => {
      const site = reExSite()
      const sameSite = registrationServiceSite()
      const otherSite = registrationServiceSite({
        siteId: 2,
        orsId: '002',
        ...volgaFibres,
        destinationCountry: 'Russia',
        cityOrTown: 'Kazan',
        packagingWasteCategory: 'fibre'
      })

      const matches = matchOverseasSites([site], [sameSite, otherSite])

      expect(matches.candidates.get(site)).toEqual([
        {
          reason: 'noConflictingDetails',
          site: expect.objectContaining({ orsId: '001' }),
          differences: [],
          agreeingFields: 5,
          pairing: { site, by: 'rules' },
          chosenBy: []
        },
        {
          reason: null,
          site: expect.objectContaining({ orsId: '002' }),
          differences: [
            'overseasReprocessorName',
            'destinationCountry',
            'addressLine1',
            'cityOrTown',
            'packagingWasteCategory'
          ],
          agreeingFields: 0,
          pairing: null,
          chosenBy: []
        }
      ])
    })

    test('Should put first the candidate sharing the most telling thing, whatever the order of ORS IDs', () => {
      const site = reExSite({ orsId: '003' })
      const sharesNumber = registrationServiceSite({
        orsId: '003',
        ...volgaFibres
      })
      const sharesLine1 = registrationServiceSite({
        siteId: 2,
        orsId: '002',
        overseasReprocessorName: 'Acme Recycling'
      })
      const sharesName = registrationServiceSite({
        siteId: 3,
        orsId: '001',
        addressLine1: '1 Other Road'
      })

      const matches = matchOverseasSites(
        [site],
        [sharesNumber, sharesLine1, sharesName]
      )

      expect(candidatesOf(matches, site)).toEqual([
        {
          orsId: '001',
          reason: 'sameName',
          agreeingFields: 4,
          pairedWith: null
        },
        {
          orsId: '002',
          reason: 'sameAddressLine1',
          agreeingFields: 4,
          pairedWith: null
        },
        {
          orsId: '003',
          reason: 'sameOrsId',
          agreeingFields: 3,
          pairedWith: null
        }
      ])
    })

    test('Should put first, of candidates sharing the same thing, the one with more fields agreeing', () => {
      const site = reExSite({ orsId: '003', addressLine1: '1 Other Road' })
      const fewerAgree = registrationServiceSite({
        orsId: '001',
        cityOrTown: 'Howrah'
      })
      const moreAgree = registrationServiceSite({ siteId: 2, orsId: '002' })

      const matches = matchOverseasSites([site], [fewerAgree, moreAgree])

      expect(candidatesOf(matches, site)).toEqual([
        {
          orsId: '002',
          reason: 'sameName',
          agreeingFields: 4,
          pairedWith: null
        },
        {
          orsId: '001',
          reason: 'sameName',
          agreeingFields: 3,
          pairedWith: null
        }
      ])
    })

    test('Should put an unpaired candidate ahead of one paired with another site, when both share as much', () => {
      const site = reExSite({ orsId: '003', addressLine1: '4 Port Lane' })
      const pairedSite = reExSite({ orsId: '001', addressLine1: '9 Dock Road' })
      const paired = registrationServiceSite({
        orsId: '001',
        addressLine1: '9 Dock Road'
      })
      const unpaired = registrationServiceSite({
        siteId: 2,
        orsId: '002',
        addressLine1: '7 Quay Road'
      })

      const matches = matchOverseasSites([site, pairedSite], [paired, unpaired])

      expect(candidatesOf(matches, site)).toEqual([
        {
          orsId: '002',
          reason: 'sameName',
          agreeingFields: 4,
          pairedWith: null
        },
        {
          orsId: '001',
          reason: 'sameName',
          agreeingFields: 4,
          pairedWith: '001'
        }
      ])
    })

    test("Should not count a candidate paired with the site itself as paired, so the site's own partner leads", () => {
      const site = reExSite({ cityOrTown: null })
      const partner = registrationServiceSite()
      const lookalike = registrationServiceSite({ siteId: 2, orsId: '000' })

      const matches = matchOverseasSites([site], [partner, lookalike])

      expect(candidatesOf(matches, site)).toEqual([
        {
          orsId: '001',
          reason: 'noConflictingDetails',
          agreeingFields: 4,
          pairedWith: '001'
        },
        {
          orsId: '000',
          reason: 'noConflictingDetails',
          agreeingFields: 4,
          pairedWith: null
        }
      ])
    })

    test('Should list as candidates the registration service copies a person decided, paired by that decision', () => {
      const renamed = reExSite({ overseasReprocessorName: 'Acme Recycling' })
      const copy = registrationServiceSite()

      const matches = matchOverseasSites(
        [renamed],
        [copy],
        [decisionOn(renamed, [copy])]
      )

      expect(matches.candidates.get(renamed)?.[0].pairing).toEqual({
        site: renamed,
        by: 'decision'
      })
      expect(candidatesOf(matches, renamed)).toEqual([
        {
          orsId: '001',
          reason: 'sameAddressLine1',
          agreeingFields: 4,
          pairedWith: '001'
        }
      ])
    })

    test('Should list no candidates for a re-ex site in a registration the registration service leaves out', () => {
      const site = reExSite()

      const matches = matchOverseasSites([site], [])

      expect(matches.candidates.get(site)).toBeUndefined()
    })
  })
})
