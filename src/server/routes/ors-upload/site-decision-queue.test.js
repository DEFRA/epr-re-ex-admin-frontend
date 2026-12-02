import {
  decisionOn,
  madeUpRegistrationServiceCopy as copy,
  madeUpReExSite as reExSite
} from '#server/common/test-helpers/site-match-decisions.js'
import { decidableSites, sitesToDecide } from './site-decision-queue.js'

/** @import { SiteToDecide } from './site-decision-queue.js' */

/**
 * Each site's registration number and ORS ID, in the order they are asked
 * about.
 *
 * @param {SiteToDecide[]} queue
 */
const keysOf = (queue) =>
  queue.map(({ site }) => `${site.registrationNumber} ${site.orsId}`)

const volgaFibres = {
  overseasReprocessorName: 'Volga Fibres',
  addressLine1: '5 Quay Road'
}

const secondRegistration = 'R26ER5000490002ST'

describe('sitesToDecide', () => {
  test('Should ask about a 2026 site in re-ex only, with every registration service site in its registration as a candidate', () => {
    const site = reExSite({ orsId: '002', ...volgaFibres })

    expect(sitesToDecide([site], [copy()], [])).toEqual([
      {
        site,
        pairedWith: null,
        checks: [],
        numberAlsoHeldBy: null,
        decision: undefined,
        needsPerson: true,
        candidates: [
          expect.objectContaining({
            reason: null,
            site: expect.objectContaining({ orsId: '001' })
          })
        ]
      }
    ])
  })

  test('Should say when a registration service site keeps the ORS ID of a 2026 site in re-ex only', () => {
    const site = reExSite({ ...volgaFibres })

    const [asked] = sitesToDecide([site], [copy()], [])

    expect(asked.numberAlsoHeldBy).toEqual(
      expect.objectContaining({ overseasReprocessorName: 'Bengal Steelworks' })
    )
  })

  test('Should ask about a pair a person should check, with the site it is paired with and why', () => {
    const site = reExSite({
      overseasReprocessorName: 'Bengal Steelworks (formerly Acme Recycling)'
    })
    const partner = copy({ overseasReprocessorName: 'Acme Recycling' })

    expect(sitesToDecide([site], [partner], [])).toEqual([
      expect.objectContaining({
        site,
        pairedWith: expect.objectContaining({
          overseasReprocessorName: 'Acme Recycling'
        }),
        checks: ['formerName']
      })
    ])
  })

  test('Should ask about a pair whose 2026 site could have paired with another site', () => {
    const site = reExSite({ cityOrTown: null })
    const other = copy({ siteId: 2, orsId: '002', cityOrTown: 'Howrah' })

    expect(sitesToDecide([site], [copy(), other], [])).toEqual([
      expect.objectContaining({ site, checks: ['severalCandidates'] })
    ])
  })

  test('Should ask about a pair whose registration service site has several ORS IDs a summary log could use', () => {
    const site = reExSite()
    const inProgress = copy({
      applicationReference: 'APP-2',
      applicationStatus: 'In progress',
      accreditationNumber: null,
      orsId: '002'
    })

    expect(sitesToDecide([site], [copy(), inProgress], [])).toEqual([
      expect.objectContaining({ site, checks: ['severalOrsIds'] })
    ])
  })

  test('Should not ask again about a site whose decision holds, though its registration service site has several ORS IDs', () => {
    const site = reExSite()
    const inProgress = copy({
      applicationReference: 'APP-2',
      applicationStatus: 'In progress',
      accreditationNumber: null,
      orsId: '002'
    })

    expect(
      sitesToDecide(
        [site],
        [copy(), inProgress],
        [decisionOn(site, [copy(), inProgress])]
      )
    ).toEqual([])
  })

  test('Should not ask about a pair with nothing to check, or a site whose decision holds', () => {
    const paired = reExSite()
    const decidedNone = reExSite({ orsId: '002', ...volgaFibres })
    const renamed = reExSite({
      orsId: '003',
      overseasReprocessorName: 'Acme Recycling'
    })
    const renamedCopy = copy({ siteId: 3, orsId: '003' })

    expect(
      sitesToDecide(
        [paired, decidedNone, renamed],
        [copy(), renamedCopy],
        [decisionOn(decidedNone, []), decisionOn(renamed, [renamedCopy])]
      )
    ).toEqual([])
  })

  test('Should ask first about the sites whose decision has gone stale, giving the decision', () => {
    const undecided = reExSite({ orsId: '002', ...volgaFibres })
    const changed = reExSite({ orsId: '005', overseasReprocessorName: 'Ural' })
    const staleDecision = decisionOn(
      reExSite({ orsId: '005', overseasReprocessorName: 'Ural Metals' }),
      []
    )

    const queue = sitesToDecide([undecided, changed], [copy()], [staleDecision])

    expect(keysOf(queue)).toEqual([
      'R26ER5000490001ST 005',
      'R26ER5000490001ST 002'
    ])
    expect(queue[0]).toEqual(
      expect.objectContaining({
        checks: ['decisionOutOfDate'],
        decision: staleDecision
      })
    )
  })

  test('Should mark a pair the rules made for a site whose decision has gone stale', () => {
    const site = reExSite()
    const staleDecision = decisionOn(reExSite({ cityOrTown: 'Howrah' }), [])

    expect(sitesToDecide([site], [copy()], [staleDecision])).toEqual([
      expect.objectContaining({
        site,
        checks: ['decisionOutOfDate'],
        decision: staleDecision
      })
    ])
  })

  test('Should ask about each site by registration number, then ORS ID', () => {
    const sites = [
      reExSite({
        registrationNumber: secondRegistration,
        orsId: '001',
        ...volgaFibres
      }),
      reExSite({ orsId: '003', ...volgaFibres }),
      reExSite({ orsId: '002', ...volgaFibres })
    ]
    const copies = [
      copy({ orsId: '009' }),
      copy({ registrationNumber: secondRegistration, orsId: '009' })
    ]

    expect(keysOf(sitesToDecide(sites, copies, []))).toEqual([
      'R26ER5000490001ST 002',
      'R26ER5000490001ST 003',
      `${secondRegistration} 001`
    ])
  })

  test('Should leave out a 2026 site with no ORS ID, since a decision is recorded against its ORS ID', () => {
    const site = reExSite({ orsId: null, ...volgaFibres })

    expect(sitesToDecide([site], [copy()], [])).toEqual([])
  })
})

describe('decidableSites', () => {
  test('Should describe a site a person has decided, with its decision, though it needs no person', () => {
    const renamed = reExSite({ overseasReprocessorName: 'Acme Recycling' })
    const decidedNone = reExSite({ orsId: '002', ...volgaFibres })
    const decisions = [
      decisionOn(renamed, [copy()]),
      decisionOn(decidedNone, [])
    ]

    expect(decidableSites([renamed, decidedNone], [copy()], decisions)).toEqual(
      [
        expect.objectContaining({
          site: renamed,
          pairedWith: expect.objectContaining({ orsId: '001' }),
          checks: [],
          decision: decisions[0],
          needsPerson: false
        }),
        expect.objectContaining({
          site: decidedNone,
          pairedWith: null,
          checks: [],
          decision: decisions[1],
          needsPerson: false
        })
      ]
    )
  })
})
