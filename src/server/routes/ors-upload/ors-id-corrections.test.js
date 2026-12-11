import { describe, expect, test } from 'vitest'

import { registrationsToCorrect } from './ors-id-corrections.js'

/** @import { OrsIdChange } from './ors-id-changes.js' */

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
