import {
  decisionOn,
  madeUpRegistrationServiceCopy as copy,
  madeUpReExSite as reExSite
} from '#server/common/test-helpers/site-match-decisions.js'
import { orsIdChangeList, orsIdChangesCsv } from './ors-id-changes.js'

/** @import { SitesToMatch } from './sites-to-match.js' */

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
 * @param {SitesToMatch} sites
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
        decisions: []
      })
    ).toEqual([])
  })

  test("Should put a 2026 site's ORS ID back on the registration service copy it is paired with", () => {
    expect(
      changesOf({
        reExRows: [reExSite({ orsId: '002' })],
        registrationServiceRows: [copy({ orsId: '007', siteId: 4 })],
        decisions: []
      })
    ).toEqual([
      {
        registrationNumber: 'R26ER5000490001ST',
        year: 2027,
        applicationReference: 'APP-1',
        siteId: 4,
        packagingWasteCategory: 'steel',
        currentOrsId: '007',
        newOrsId: '002'
      }
    ])
  })

  test('Should give each change the packaging waste category of its own copy, as the registration service holds it', () => {
    const site = reExSite({ orsId: '002', packagingWasteCategory: 'glass' })
    const copies = [
      copy({
        orsId: '007',
        packagingWasteCategory: 'Glass remelt',
        applicationReference: 'APP-1',
        siteId: 1
      }),
      copy({
        orsId: '008',
        packagingWasteCategory: 'Glass other',
        applicationReference: 'APP-2',
        siteId: 2
      })
    ]

    const changes = changesOf({
      reExRows: [site],
      registrationServiceRows: copies,
      decisions: [decisionOn(site, copies)]
    })

    expect(changes).toEqual([
      expect.objectContaining({
        siteId: 1,
        packagingWasteCategory: 'Glass remelt'
      }),
      expect.objectContaining({
        siteId: 2,
        packagingWasteCategory: 'Glass other'
      })
    ])
  })

  test('Should leave the packaging waste category empty where the registration service holds none', () => {
    expect(
      changesOf({
        reExRows: [reExSite({ orsId: '002' })],
        registrationServiceRows: [
          copy({ orsId: '007', packagingWasteCategory: undefined })
        ],
        decisions: []
      })
    ).toEqual([expect.objectContaining({ packagingWasteCategory: null })])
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
      decisions: [decisionOn(site, copies)]
    })

    expect(changes).toEqual([
      expect.objectContaining({
        applicationReference: 'APP-2',
        siteId: 2,
        currentOrsId: '007',
        newOrsId: '002'
      })
    ])
  })

  test("Should move a registration service site that is not paired off a 2026 site's ORS ID, leaving its new ORS ID to the migration", () => {
    const changes = changesOf({
      reExRows: [reExSite({ orsId: '001' })],
      registrationServiceRows: [
        copy({ orsId: '007', siteId: 1 }),
        copy({ orsId: '001', siteId: 2, ...volgaFibres })
      ],
      decisions: []
    })

    expect(changes).toEqual([
      expect.objectContaining({
        siteId: 1,
        currentOrsId: '007',
        newOrsId: '001'
      }),
      expect.objectContaining({
        siteId: 2,
        currentOrsId: '001',
        newOrsId: null
      })
    ])
  })

  test('Should move a site off the ORS ID of a 2026 site a person decided has no registration service site', () => {
    const site = reExSite({ orsId: '001', ...volgaFibres })

    const changes = changesOf({
      reExRows: [site],
      registrationServiceRows: [copy({ orsId: '001', siteId: 3 })],
      decisions: [decisionOn(site, [])]
    })

    expect(changes).toEqual([
      expect.objectContaining({
        siteId: 3,
        currentOrsId: '001',
        newOrsId: null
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
      decisions: []
    })

    expect(changes).toEqual([
      expect.objectContaining({
        siteId: 1,
        currentOrsId: '002',
        newOrsId: '001'
      }),
      expect.objectContaining({
        siteId: 2,
        currentOrsId: '003',
        newOrsId: '002'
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
      decisions: []
    })

    expect(changes).toEqual([
      expect.objectContaining({
        siteId: 1,
        currentOrsId: '002',
        newOrsId: null
      }),
      expect.objectContaining({
        siteId: 2,
        currentOrsId: '005',
        newOrsId: '002'
      })
    ])
  })

  test('Should pair a site as a person decided, whatever its details', () => {
    const site = reExSite({ orsId: '001', ...volgaFibres })
    const chosen = copy({ orsId: '009', siteId: 5, ...indusRecycling })

    const changes = changesOf({
      reExRows: [site],
      registrationServiceRows: [chosen],
      decisions: [decisionOn(site, [chosen])]
    })

    expect(changes).toEqual([
      expect.objectContaining({
        siteId: 5,
        currentOrsId: '009',
        newOrsId: '001'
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
        decisions: []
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
        decisions: []
      })
    ).toEqual([])
  })

  test('Should name a copy with no application reference by its year and site ID alone', () => {
    const [change] = changesOf({
      reExRows: [reExSite({ orsId: '002' })],
      registrationServiceRows: [
        copy({ orsId: '007', applicationReference: null })
      ],
      decisions: []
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
      decisions: []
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
      decisions: []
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
        decisions: []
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
        decisions: [decision]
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
        decisions: [decisionOn(goneSite, [copy({ siteId: 7 })])]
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
        ]
      })
    ).toEqual({ ready: true, changes: [] })
  })

  test('Should treat an empty 2026 ORS ID as no ORS ID', () => {
    expect(
      changesOf({
        reExRows: [reExSite({ orsId: '' })],
        registrationServiceRows: [copy({ orsId: '007' })],
        decisions: []
      })
    ).toEqual([])
  })
})

describe('orsIdChangesCsv', () => {
  test('Should give a header and a row for each change, leaving the new ORS ID blank where the migration gives one', async () => {
    const csv = await orsIdChangesCsv([
      {
        registrationNumber: 'R26ER5000490001ST',
        year: 2027,
        applicationReference: 'APP-1',
        siteId: 4,
        packagingWasteCategory: 'Glass remelt',
        currentOrsId: '007',
        newOrsId: '002'
      },
      {
        registrationNumber: 'R26ER5000490001ST',
        year: 2027,
        applicationReference: null,
        siteId: 5,
        packagingWasteCategory: null,
        currentOrsId: '002',
        newOrsId: null
      }
    ])

    expect(csv.replace(/^\uFEFF/, '').split('\n')).toEqual([
      'Registration number,Application year,Application reference,Site ID,Current ORS ID,New ORS ID,Packaging waste category',
      'R26ER5000490001ST,2027,APP-1,4,007,002,Glass remelt',
      'R26ER5000490001ST,2027,,5,002,,'
    ])
  })
})
