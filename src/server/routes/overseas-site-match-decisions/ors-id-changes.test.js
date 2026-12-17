import {
  decisionOn,
  madeUpRegistrationServiceCopy as copy,
  madeUpReExSite as reExSite
} from './test-helpers/site-match-decisions.js'
import {
  isBeforeFix,
  orsIdChangeList,
  orsIdChangesCsv
} from './ors-id-changes.js'

const gangesMetals = {
  overseasReprocessorName: 'Ganges Metals',
  addressLine1: '3 River Street'
}

const volgaFibres = {
  overseasReprocessorName: 'Volga Fibres',
  addressLine1: '5 Quay Road'
}

const indusRecycling = {
  overseasReprocessorName: 'Indus Recycling',
  addressLine1: '4 Port Lane'
}

const secondRegistration = 'R26ER5000490002ST'

/**
 * @param {Parameters<typeof orsIdChangeList>[0]} sites
 */
const changesOf = (sites) => {
  const list = orsIdChangeList(sites)
  if (!list.ready) {
    throw new Error('Expected the list of ORS ID changes to be ready')
  }
  return list.changes
}

describe('orsIdChangeList', () => {
  test('Should list no change for a site whose copy holds its 2026 ORS ID', () => {
    expect(
      changesOf({
        reExRows: [reExSite()],
        registrationServiceRows: [copy()],
        decisions: [],
        flags: []
      })
    ).toEqual([])
  })

  test("Should put a 2026 site's ORS ID back on the registration service copy it is paired with", () => {
    expect(
      changesOf({
        reExRows: [reExSite({ orsId: '002' })],
        registrationServiceRows: [copy({ orsId: '007', siteId: 4 })],
        decisions: [],
        flags: []
      })
    ).toEqual([
      {
        registrationNumber: 'R26ER5000490001ST',
        accreditationNumber: 'A27ER5000490001ST',
        registrationMaterial: 'steel',
        year: 2027,
        applicationReference: 'APP-1',
        siteId: 4,
        currentOrsId: '007',
        newOrsId: '002',
        applicationCreatedAt: null,
        organisationNumber: '500049',
        siteName: 'Bengal Steelworks',
        siteCountry: 'India',
        siteAddress: '12 Mill Road, Kolkata, India'
      }
    ])
  })

  test('Should name the registration service copy of the site that changes, whatever the 2026 site it is paired with is called', () => {
    const site = reExSite({ orsId: '002', ...volgaFibres })
    const copies = [
      copy({
        orsId: '007',
        overseasReprocessorName: 'Volga Fibre Mills',
        destinationCountry: 'Russia',
        formattedAddress: '5 Quay Road, Samara, Russia'
      })
    ]

    expect(
      changesOf({
        reExRows: [site],
        registrationServiceRows: copies,
        decisions: [decisionOn(site, copies)],
        flags: []
      })
    ).toEqual([
      expect.objectContaining({
        siteName: 'Volga Fibre Mills',
        siteCountry: 'Russia',
        siteAddress: '5 Quay Road, Samara, Russia'
      })
    ])
  })

  test('Should name the copy that changes by its own details where a person decided copies with different details are one site', () => {
    const site = reExSite({ orsId: '002' })
    const copies = [
      copy({ orsId: '002', siteId: 1 }),
      copy({
        orsId: '007',
        applicationReference: 'APP-2',
        applicationStatus: 'Started',
        accreditationNumber: null,
        siteId: 2,
        overseasReprocessorName: 'Bengal Steel Mills',
        destinationCountry: 'Bangladesh',
        formattedAddress: '14 Mill Road, Dhaka, Bangladesh'
      })
    ]

    expect(
      changesOf({
        reExRows: [site],
        registrationServiceRows: copies,
        decisions: [decisionOn(site, copies)],
        flags: []
      })
    ).toEqual([
      expect.objectContaining({
        siteId: 2,
        siteName: 'Bengal Steel Mills',
        siteCountry: 'Bangladesh',
        siteAddress: '14 Mill Road, Dhaka, Bangladesh'
      })
    ])
  })

  test('Should leave the site details empty where the registration service row gives none', () => {
    const site = reExSite({ orsId: '002' })
    const copies = [
      copy({
        orsId: '007',
        overseasReprocessorName: undefined,
        destinationCountry: null,
        formattedAddress: null
      })
    ]

    expect(
      changesOf({
        reExRows: [site],
        registrationServiceRows: copies,
        decisions: [decisionOn(site, copies)],
        flags: []
      })
    ).toEqual([
      expect.objectContaining({
        siteName: null,
        siteCountry: null,
        siteAddress: null
      })
    ])
  })

  test.for([
    {
      when: 'its application was created at a known time',
      createdAt: { applicationCreatedAt: '2026-08-14T09:30:00.000Z' },
      expected: '2026-08-14T09:30:00.000Z'
    },
    {
      when: 'its application has no creation time',
      createdAt: { applicationCreatedAt: null },
      expected: null
    },
    {
      when: 'the backend gives no creation time at all',
      createdAt: {},
      expected: null
    }
  ])(
    "Should give a change the creation time of its copy's application when $when",
    ({ createdAt, expected }) => {
      expect(
        changesOf({
          reExRows: [reExSite({ orsId: '002' })],
          registrationServiceRows: [copy({ orsId: '007', ...createdAt })],
          decisions: [],
          flags: []
        }).map(({ applicationCreatedAt }) => applicationCreatedAt)
      ).toEqual([expected])
    }
  )

  test('Should give a change on an application still in progress the number of the accreditation its registration holds that year', () => {
    expect(
      changesOf({
        reExRows: [reExSite({ orsId: '002' })],
        registrationServiceRows: [
          copy({ orsId: '007' }),
          copy({
            orsId: '007',
            applicationReference: 'APP-2',
            applicationStatus: 'Started',
            accreditationNumber: null
          })
        ],
        decisions: [],
        flags: []
      }).map(({ applicationReference, accreditationNumber }) => [
        applicationReference,
        accreditationNumber
      ])
    ).toEqual([
      ['APP-1', 'A27ER5000490001ST'],
      ['APP-2', 'A27ER5000490001ST']
    ])
  })

  test('Should give a site added after the accreditation was granted the number of that accreditation', () => {
    expect(
      changesOf({
        reExRows: [
          reExSite({ orsId: '001' }),
          reExSite({ orsId: '003', ...gangesMetals })
        ],
        registrationServiceRows: [
          copy({ orsId: '001' }),
          copy({
            orsId: '001',
            applicationReference: 'APP-2',
            applicationStatus: 'Started',
            accreditationNumber: null
          }),
          copy({
            orsId: '009',
            applicationReference: 'APP-2',
            applicationStatus: 'Started',
            accreditationNumber: null,
            siteId: 2,
            ...gangesMetals
          })
        ],
        decisions: [],
        flags: []
      }).map(({ siteId, accreditationNumber }) => [siteId, accreditationNumber])
    ).toEqual([[2, 'A27ER5000490001ST']])
  })

  test('Should take the accreditation number from an approved application only', () => {
    expect(
      changesOf({
        reExRows: [reExSite({ orsId: '002' })],
        registrationServiceRows: [
          copy({
            orsId: '007',
            applicationStatus: 'Started',
            accreditationNumber: 'A27ER5000490099ST'
          })
        ],
        decisions: [],
        flags: []
      }).map(({ accreditationNumber }) => accreditationNumber)
    ).toEqual([null])
  })

  test.for([
    { when: 'none', accreditationNumber: null },
    { when: 'a blank one', accreditationNumber: ' ' },
    { when: 'no field at all', accreditationNumber: undefined }
  ])(
    'Should leave the accreditation number empty where the approved application in that year has $when',
    ({ accreditationNumber }) => {
      expect(
        changesOf({
          reExRows: [reExSite({ orsId: '002' })],
          registrationServiceRows: [
            copy({ orsId: '007', accreditationNumber })
          ],
          decisions: [],
          flags: []
        }).map((change) => change.accreditationNumber)
      ).toEqual([null])
    }
  )

  test('Should give each registration the number of its own accreditation', () => {
    expect(
      changesOf({
        reExRows: [
          reExSite({ orsId: '002' }),
          reExSite({ registrationNumber: secondRegistration, orsId: '002' })
        ],
        registrationServiceRows: [
          copy({ orsId: '007' }),
          copy({
            registrationNumber: secondRegistration,
            accreditationNumber: 'A27ER5000490002ST',
            orsId: '007'
          })
        ],
        decisions: [],
        flags: []
      }).map(({ registrationNumber, accreditationNumber }) => [
        registrationNumber,
        accreditationNumber
      ])
    ).toEqual([
      ['R26ER5000490001ST', 'A27ER5000490001ST'],
      [secondRegistration, 'A27ER5000490002ST']
    ])
  })

  test("Should give each copy of a site its own application's creation time", () => {
    expect(
      changesOf({
        reExRows: [reExSite({ orsId: '002' })],
        registrationServiceRows: [
          copy({
            orsId: '007',
            applicationCreatedAt: '2026-08-14T09:30:00.000Z'
          }),
          copy({
            orsId: '007',
            applicationReference: 'APP-2',
            applicationStatus: 'Started',
            accreditationNumber: null,
            applicationCreatedAt: '2026-09-02T11:00:00.000Z'
          })
        ],
        decisions: [],
        flags: []
      }).map(({ applicationReference, applicationCreatedAt }) => [
        applicationReference,
        applicationCreatedAt
      ])
    ).toEqual([
      ['APP-1', '2026-08-14T09:30:00.000Z'],
      ['APP-2', '2026-09-02T11:00:00.000Z']
    ])
  })

  test("Should give each change its registration's material", () => {
    expect(
      changesOf({
        reExRows: [
          reExSite({ orsId: '002', packagingWasteCategory: 'glass_re_melt' })
        ],
        registrationServiceRows: [
          copy({ orsId: '007', packagingWasteCategory: 'glass_re_melt' })
        ],
        decisions: [],
        flags: []
      })
    ).toEqual([
      expect.objectContaining({ registrationMaterial: 'glass_re_melt' })
    ])
  })

  test('Should leave the material empty where the registration service row gives none', () => {
    expect(
      changesOf({
        reExRows: [reExSite({ orsId: '002' })],
        registrationServiceRows: [
          copy({ orsId: '007', packagingWasteCategory: undefined })
        ],
        decisions: [],
        flags: []
      })
    ).toEqual([expect.objectContaining({ registrationMaterial: null })])
  })

  test('Should put the ORS ID back on each copy of the decided site that holds another', () => {
    const site = reExSite({ orsId: '002' })
    const copies = [
      copy({ orsId: '002', applicationReference: 'APP-1', siteId: 1 }),
      copy({
        orsId: '007',
        applicationReference: 'APP-2',
        applicationStatus: 'Started',
        accreditationNumber: null,
        siteId: 2
      })
    ]

    const changes = changesOf({
      reExRows: [site],
      registrationServiceRows: copies,
      decisions: [decisionOn(site, copies)],
      flags: []
    })

    expect(changes).toEqual([
      expect.objectContaining({
        applicationReference: 'APP-2',
        siteId: 2,
        currentOrsId: '007',
        newOrsId: '002',
        applicationCreatedAt: null
      })
    ])
  })

  test("Should move a registration service site that is not paired off a 2026 site's ORS ID, leaving its new ORS ID to the registration service", () => {
    const changes = changesOf({
      reExRows: [reExSite({ orsId: '001' })],
      registrationServiceRows: [
        copy({ orsId: '007', siteId: 1 }),
        copy({ orsId: '001', siteId: 2, ...volgaFibres })
      ],
      decisions: [],
      flags: []
    })

    expect(changes).toEqual([
      expect.objectContaining({
        siteId: 1,
        currentOrsId: '007',
        newOrsId: '001',
        applicationCreatedAt: null
      }),
      expect.objectContaining({
        siteId: 2,
        currentOrsId: '001',
        newOrsId: null,
        applicationCreatedAt: null
      })
    ])
  })

  test('Should move a site off the ORS ID of a 2026 site a person decided has no registration service site', () => {
    const site = reExSite({ orsId: '001', ...volgaFibres })

    const changes = changesOf({
      reExRows: [site],
      registrationServiceRows: [copy({ orsId: '001', siteId: 3 })],
      decisions: [decisionOn(site, [])],
      flags: []
    })

    expect(changes).toEqual([
      expect.objectContaining({
        siteId: 3,
        currentOrsId: '001',
        newOrsId: null,
        applicationCreatedAt: null
      })
    ])
  })

  test('Should pass ORS IDs along a chain, each site taking the ORS ID of the 2026 site it is paired with', () => {
    const changes = changesOf({
      reExRows: [
        reExSite({ orsId: '001' }),
        reExSite({ orsId: '002', ...gangesMetals })
      ],
      registrationServiceRows: [
        copy({ orsId: '002', siteId: 1 }),
        copy({ orsId: '003', siteId: 2, ...gangesMetals })
      ],
      decisions: [],
      flags: []
    })

    expect(changes).toEqual([
      expect.objectContaining({
        siteId: 1,
        currentOrsId: '002',
        newOrsId: '001',
        applicationCreatedAt: null
      }),
      expect.objectContaining({
        siteId: 2,
        currentOrsId: '003',
        newOrsId: '002',
        applicationCreatedAt: null
      })
    ])
  })

  test("Should move a site paired with a 2026 site that has no ORS ID off another 2026 site's ORS ID", () => {
    const changes = changesOf({
      reExRows: [
        reExSite({ orsId: null }),
        reExSite({ orsId: '002', ...gangesMetals })
      ],
      registrationServiceRows: [
        copy({ orsId: '002', siteId: 1 }),
        copy({ orsId: '005', siteId: 2, ...gangesMetals })
      ],
      decisions: [],
      flags: []
    })

    expect(changes).toEqual([
      expect.objectContaining({
        siteId: 1,
        currentOrsId: '002',
        newOrsId: null,
        applicationCreatedAt: null
      }),
      expect.objectContaining({
        siteId: 2,
        currentOrsId: '005',
        newOrsId: '002',
        applicationCreatedAt: null
      })
    ])
  })

  test('Should pair a site as a person decided, whatever its details', () => {
    const site = reExSite({ orsId: '001', ...volgaFibres })
    const chosen = copy({ orsId: '009', siteId: 5, ...indusRecycling })

    const changes = changesOf({
      reExRows: [site],
      registrationServiceRows: [chosen],
      decisions: [decisionOn(site, [chosen])],
      flags: []
    })

    expect(changes).toEqual([
      expect.objectContaining({
        siteId: 5,
        currentOrsId: '009',
        newOrsId: '001',
        applicationCreatedAt: null
      })
    ])
  })

  test("Should leave a registration service site alone when it holds another registration's 2026 ORS ID", () => {
    expect(
      changesOf({
        reExRows: [reExSite({ orsId: '001' })],
        registrationServiceRows: [
          copy(),
          copy({
            registrationNumber: secondRegistration,
            orsId: '001',
            ...volgaFibres
          })
        ],
        decisions: [],
        flags: []
      })
    ).toEqual([])
  })

  test('Should leave a registration service site with no 2026 ORS ID alone when it is not paired', () => {
    expect(
      changesOf({
        reExRows: [reExSite()],
        registrationServiceRows: [
          copy(),
          copy({ orsId: '008', siteId: 2, ...volgaFibres }),
          copy({ orsId: null, siteId: 3, ...indusRecycling })
        ],
        decisions: [],
        flags: []
      })
    ).toEqual([])
  })

  test('Should name a copy with no application reference by its year and site ID alone', () => {
    const [change] = changesOf({
      reExRows: [reExSite({ orsId: '002' })],
      registrationServiceRows: [
        copy({ orsId: '007', applicationReference: null })
      ],
      decisions: [],
      flags: []
    })

    expect(change.applicationReference).toBeNull()
  })

  test('Should list the changes by registration number, then application, then site ID', () => {
    const changes = changesOf({
      reExRows: [
        reExSite({ registrationNumber: secondRegistration, orsId: '001' }),
        reExSite({ orsId: '002' }),
        reExSite({ orsId: '003', ...gangesMetals })
      ],
      registrationServiceRows: [
        copy({
          registrationNumber: secondRegistration,
          orsId: '009',
          siteId: 1
        }),
        copy({ orsId: '008', siteId: 9, ...gangesMetals }),
        copy({ orsId: '007', siteId: 2 })
      ],
      decisions: [],
      flags: []
    })

    expect(
      changes.map(({ registrationNumber, siteId }) => [
        registrationNumber,
        siteId
      ])
    ).toEqual([
      ['R26ER5000490001ST', 2],
      ['R26ER5000490001ST', 9],
      [secondRegistration, 1]
    ])
  })

  test('Should list a copy with no application reference before the copies with one in its year', () => {
    const changes = changesOf({
      reExRows: [
        reExSite({ orsId: '001' }),
        reExSite({ orsId: '002', ...gangesMetals })
      ],
      registrationServiceRows: [
        copy({ orsId: '007', applicationReference: 'APP-1', siteId: 1 }),
        copy({
          orsId: '008',
          applicationReference: null,
          applicationStatus: 'Started',
          accreditationNumber: null,
          siteId: 2,
          ...gangesMetals
        })
      ],
      decisions: [],
      flags: []
    })

    expect(changes.map(({ siteId }) => siteId)).toEqual([2, 1])
  })

  test('Should not be ready while a 2026 site needs a person, and say how many do', () => {
    expect(
      orsIdChangeList({
        reExRows: [
          reExSite({ orsId: '002', ...volgaFibres }),
          reExSite({ orsId: '003', ...indusRecycling })
        ],
        registrationServiceRows: [copy()],
        decisions: [],
        flags: []
      })
    ).toEqual({ ready: false, sitesNeedingAPerson: 2, missingCopies: [] })
  })

  test('Should not be ready while a decision names a registration service copy that no longer exists, and say which', () => {
    const site = reExSite({ orsId: '001' })
    const gone = copy({
      orsId: '001',
      applicationReference: 'APP-9',
      siteId: 7
    })
    const decision = decisionOn(site, [copy(), gone])

    expect(
      orsIdChangeList({
        reExRows: [site],
        registrationServiceRows: [copy()],
        decisions: [decision],
        flags: []
      })
    ).toEqual({
      ready: false,
      sitesNeedingAPerson: 0,
      missingCopies: [
        {
          decision,
          copy: { year: 2027, applicationReference: 'APP-9', siteId: 7 }
        }
      ]
    })
  })

  test('Should ignore a missing copy chosen for a 2026 site that is gone, since that decision applies to nothing', () => {
    const goneSite = reExSite({ orsId: '005', ...volgaFibres })

    expect(
      orsIdChangeList({
        reExRows: [reExSite()],
        registrationServiceRows: [copy()],
        decisions: [decisionOn(goneSite, [copy({ siteId: 7 })])],
        flags: []
      })
    ).toEqual({ ready: true, changes: [] })
  })
  test('Should ignore a missing copy chosen for a 2026 site in a registration the registration service no longer holds, since no person can decide it again', () => {
    const site = reExSite({ registrationNumber: secondRegistration })

    expect(
      orsIdChangeList({
        reExRows: [reExSite(), site],
        registrationServiceRows: [copy()],
        decisions: [
          decisionOn(site, [copy({ registrationNumber: secondRegistration })])
        ],
        flags: []
      })
    ).toEqual({ ready: true, changes: [] })
  })

  test('Should treat an empty 2026 ORS ID as no ORS ID', () => {
    expect(
      changesOf({
        reExRows: [reExSite({ orsId: '' })],
        registrationServiceRows: [copy({ orsId: '007' })],
        decisions: [],
        flags: []
      })
    ).toEqual([])
  })
})

describe('isBeforeFix', () => {
  test('Should hold an application created on 5 October 2026, before RA-580 reached production, as before the fix', () => {
    expect(
      isBeforeFix({ applicationCreatedAt: '2026-10-05T09:00:00.000Z' })
    ).toBe(true)
  })

  test('Should hold an application created just before the production release at 15:16:02 UTC on 8 October 2026 as before the fix', () => {
    expect(
      isBeforeFix({ applicationCreatedAt: '2026-10-08T15:16:01.999Z' })
    ).toBe(true)
  })

  test('Should hold an application created from the production release at 15:16:02 UTC on 8 October 2026 as not before the fix', () => {
    expect(
      isBeforeFix({ applicationCreatedAt: '2026-10-08T15:16:02.000Z' })
    ).toBe(false)
  })

  test('Should hold an application created after the production release as not before the fix', () => {
    expect(
      isBeforeFix({ applicationCreatedAt: '2026-10-09T10:00:00.000Z' })
    ).toBe(false)
  })

  test('Should hold an application with no creation time as before the fix', () => {
    expect(isBeforeFix({ applicationCreatedAt: null })).toBe(true)
  })
})

describe('orsIdChangesCsv', () => {
  test('Should give a header and a row for each change, leaving the new ORS ID, a missing accreditation number, an unknown creation time and unknown site details blank', async () => {
    const csv = await orsIdChangesCsv([
      {
        registrationNumber: 'R26ER5000490001ST',
        registrationMaterial: 'glass_re_melt',
        year: 2027,
        applicationReference: 'APP-1',
        accreditationNumber: 'A27ER5000490001ST',
        siteId: 4,
        currentOrsId: '007',
        newOrsId: '002',
        applicationCreatedAt: '2026-08-14T09:30:00.000Z',
        organisationNumber: '500049',
        operatorName: 'Made Up Exports Ltd',
        siteName: 'Bengal Steelworks',
        siteCountry: 'India',
        siteAddress: '12 Mill Road, Kolkata, India'
      },
      {
        registrationNumber: 'R26ER5000490001ST',
        registrationMaterial: null,
        year: 2027,
        applicationReference: null,
        accreditationNumber: null,
        siteId: 5,
        currentOrsId: '002',
        newOrsId: null,
        applicationCreatedAt: null,
        organisationNumber: '500049',
        operatorName: 'Made Up Exports Ltd',
        siteName: null,
        siteCountry: null,
        siteAddress: null
      },
      {
        registrationNumber: 'R26ER5000490001ST',
        registrationMaterial: 'glass_re_melt',
        year: 2027,
        applicationReference: 'APP-2',
        accreditationNumber: null,
        siteId: 6,
        currentOrsId: '003',
        newOrsId: '004',
        applicationCreatedAt: '2026-10-09T14:05:00.000Z',
        organisationNumber: '500049',
        operatorName: 'Made Up Exports Ltd',
        siteName: null,
        siteCountry: null,
        siteAddress: null
      }
    ])

    expect(csv.replace(/^\uFEFF/, '').split('\n')).toEqual([
      'Registration number,Accreditation number,Registration material,Application year,Application reference,Site ID,Current ORS ID,New ORS ID,Application created,Before fix,Operator name,Site name,Site country,Site address',
      'R26ER5000490001ST,A27ER5000490001ST,glass_re_melt,2027,APP-1,4,007,002,2026-08-14T09:30:00.000Z,Yes,Made Up Exports Ltd,Bengal Steelworks,India,"12 Mill Road, Kolkata, India"',
      'R26ER5000490001ST,,,2027,,5,002,,,Yes,Made Up Exports Ltd,,,',
      'R26ER5000490001ST,,glass_re_melt,2027,APP-2,6,003,004,2026-10-09T14:05:00.000Z,No,Made Up Exports Ltd,,,'
    ])
  })
})
