import { describe, expect, test } from 'vitest'

import { correctionsOf, registrationsToCorrect } from './ors-id-corrections.js'

/** @import { OrsIdChange } from './ors-id-changes.js' */
/** @import { AppliedSite } from './ors-id-corrections.js' */

/**
 * A made-up change to one copy of a site.
 *
 * @param {Partial<OrsIdChange>} [overrides]
 * @returns {OrsIdChange}
 */
const changeOf = (overrides = {}) => ({
  registrationNumber: 'R26ER5000490001ST',
  accreditationNumber: 'A27ER5000490001ST',
  registrationMaterial: 'steel',
  year: 2027,
  applicationReference: 'APP-1',
  siteId: 1,
  currentOrsId: '007',
  newOrsId: '002',
  applicationCreatedAt: null,
  organisationNumber: '500049',
  siteName: 'Bengal Steelworks',
  siteCountry: 'India',
  siteAddress: '12 Mill Road, Kolkata, India',
  ...overrides
})

describe('registrationsToCorrect', () => {
  test('gathers each registration’s changes, in the order they come', () => {
    const first = changeOf({ siteId: 1 })
    const second = changeOf({ siteId: 3, newOrsId: null })
    const other = changeOf({
      organisationNumber: '500050',
      registrationNumber: 'R26ER5000500001PA',
      siteId: 2
    })

    expect(registrationsToCorrect([first, second, other])).toStrictEqual([
      {
        organisationNumber: '500049',
        registrationNumber: 'R26ER5000490001ST',
        changes: [first, second]
      },
      {
        organisationNumber: '500050',
        registrationNumber: 'R26ER5000500001PA',
        changes: [other]
      }
    ])
  })

  test('gives no registration when there are no changes', () => {
    expect(registrationsToCorrect([])).toStrictEqual([])
  })
})

describe('correctionsOf', () => {
  const ann = { id: 'user-2', email: 'ann@example.com', name: 'Ann' }

  /**
   * A made-up site of the steel registration whose changes were sent.
   *
   * @param {string} orsId
   * @param {Partial<AppliedSite['application']>} [application]
   * @returns {AppliedSite}
   */
  const siteOf = (orsId, application = {}) => ({
    organisationNumber: '500049',
    registrationNumber: 'R26ER5000490001ST',
    orsId,
    application: {
      status: 'applied',
      requestId: 'request-1',
      moves: [{ copy: { year: 2027, siteId: 1 }, from: '007', to: orsId }],
      appliedBy: ann,
      appliedAt: '2026-12-14T10:00:00.000Z',
      ...application
    }
  })

  test('gathers the sites one request moved into the registration’s correction', () => {
    const second = siteOf('003', {
      moves: [
        { copy: { year: 2027, siteId: 2 }, from: '009', to: '003' },
        { copy: { year: 2027, siteId: 4 }, from: '003', to: null }
      ]
    })

    expect(correctionsOf([siteOf('002'), second])).toStrictEqual([
      {
        organisationNumber: '500049',
        registrationNumber: 'R26ER5000490001ST',
        status: 'applied',
        changes: [
          {
            copy: { year: 2027, siteId: 1 },
            currentOrsId: '007',
            newOrsId: '002'
          },
          {
            copy: { year: 2027, siteId: 2 },
            currentOrsId: '009',
            newOrsId: '003'
          },
          {
            copy: { year: 2027, siteId: 4 },
            currentOrsId: '003',
            newOrsId: null
          }
        ],
        appliedBy: ann,
        appliedAt: '2026-12-14T10:00:00.000Z'
      }
    ])
  })

  test('says a correction is pending while any of its sites is', () => {
    expect(
      correctionsOf([siteOf('002'), siteOf('003', { status: 'pending' })])
    ).toMatchObject([{ status: 'pending' }])
  })

  test('takes the registration’s latest request', () => {
    const later = siteOf('003', {
      requestId: 'request-2',
      status: 'pending',
      appliedAt: '2026-12-14T11:00:00.000Z'
    })

    expect(correctionsOf([siteOf('002'), later])).toMatchObject([
      {
        status: 'pending',
        changes: [{ newOrsId: '003' }],
        appliedAt: '2026-12-14T11:00:00.000Z'
      }
    ])
  })

  test('leaves out a refused request, which changed nothing', () => {
    const refused = siteOf('003', {
      requestId: 'request-2',
      status: 'refused',
      appliedAt: '2026-12-14T11:00:00.000Z'
    })

    expect(correctionsOf([siteOf('002'), refused])).toMatchObject([
      { status: 'applied', changes: [{ newOrsId: '002' }] }
    ])
    expect(correctionsOf([refused])).toStrictEqual([])
  })

  test('gives each registration its own correction', () => {
    const other = {
      ...siteOf('002'),
      organisationNumber: '500050',
      registrationNumber: 'R26ER5000500001PA'
    }

    expect(
      correctionsOf([siteOf('002'), other]).map(
        ({ registrationNumber }) => registrationNumber
      )
    ).toStrictEqual(['R26ER5000490001ST', 'R26ER5000500001PA'])
  })
})
