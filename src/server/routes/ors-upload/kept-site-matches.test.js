import {
  decisionOn,
  madeUpRegistrationServiceCopy as registrationServiceSite,
  madeUpReExSite as reExSite
} from '#server/common/test-helpers/site-match-decisions.js'
import { matchOverseasSitesTimed } from './kept-site-matches.js'

describe('matchOverseasSitesTimed', () => {
  const otherRegistration = {
    orgId: 500050,
    registrationNumber: 'R26ER5000500001ST'
  }
  const reExRows = [reExSite(), reExSite(otherRegistration)]
  const registrationServiceRows = [
    registrationServiceSite(),
    registrationServiceSite({ ...otherRegistration, siteId: 2 })
  ]

  test('Should match every registration the first time it sees its rows', () => {
    const { stats } = matchOverseasSitesTimed(
      [reExSite({ orsId: '009' }), reExSite(otherRegistration)],
      registrationServiceRows
    )

    expect(stats).toEqual({
      registrations: 2,
      recomputed: 2,
      slowest: {
        ms: expect.any(Number),
        reExRows: 1,
        registrationServiceRows: 1
      }
    })
  })

  test('Should keep the matches of registrations whose rows have not changed', () => {
    const first = matchOverseasSitesTimed(reExRows, registrationServiceRows)

    const again = matchOverseasSitesTimed(reExRows, registrationServiceRows)

    expect(again.stats).toEqual({
      registrations: 2,
      recomputed: 0,
      slowest: { ms: 0, reExRows: 0, registrationServiceRows: 0 }
    })
    expect(again.matches).toEqual(first.matches)
  })

  test('Should match again only the registration a new decision is about', () => {
    matchOverseasSitesTimed(reExRows, registrationServiceRows)

    const { matches, stats } = matchOverseasSitesTimed(
      reExRows,
      registrationServiceRows,
      [decisionOn(reExRows[0], [])]
    )

    expect(stats.recomputed).toBe(1)
    expect(matches.noCounterpart.map(({ site }) => site)).toEqual([reExRows[0]])
    expect(matches.sameNumber.map(({ reEx }) => reEx)).toEqual([reExRows[1]])
  })
})
