import { vi, beforeEach, describe, test, expect } from 'vitest'
import { overseasSiteMatchDecisions } from './index.js'
import { overseasSiteMatchRoutes } from './constants.js'

describe('#overseas-site-match-decisions routes plugin', () => {
  const mockServer = {
    route: vi.fn()
  }

  beforeEach(() => {
    vi.clearAllMocks()
  })

  test('Should have correct plugin name', () => {
    expect(overseasSiteMatchDecisions.plugin.name).toBe(
      'overseas-site-match-decisions'
    )
  })

  test('Should register routes', () => {
    overseasSiteMatchDecisions.plugin.register(mockServer)

    expect(mockServer.route).toHaveBeenCalledTimes(1)
    expect(mockServer.route).toHaveBeenCalledWith(expect.any(Array))
  })

  test('Should register the matching, decision and apply routes', () => {
    overseasSiteMatchDecisions.plugin.register(mockServer)

    const registeredRoutes = mockServer.route.mock.calls[0][0]

    expect(registeredRoutes).toHaveLength(10)

    expect(registeredRoutes[0]).toMatchObject({
      method: 'POST',
      path: overseasSiteMatchRoutes.registrationServiceDownload
    })
    expect(registeredRoutes[0]).not.toHaveProperty('options.pre')

    expect(registeredRoutes[1]).toMatchObject({
      method: 'GET',
      path: overseasSiteMatchRoutes.matches,
      options: {
        app: {
          pageTitle:
            'Overseas reprocessing sites matched with the registration service'
        }
      }
    })
    expect(registeredRoutes[1].options.pre).toHaveLength(1)

    expect(registeredRoutes[2]).toMatchObject({
      method: 'GET',
      path: overseasSiteMatchRoutes.orsIdChanges,
      options: {
        app: {
          pageTitle:
            'Overseas reprocessing sites matched with the registration service'
        }
      }
    })
    expect(registeredRoutes[2].options.pre).toHaveLength(1)

    expect(
      registeredRoutes.slice(6).map(({ method, path, options }) => ({
        method,
        path,
        pageTitle: options.app.pageTitle,
        pre: options.pre.length
      }))
    ).toEqual([
      {
        method: 'GET',
        path: overseasSiteMatchRoutes.apply,
        pageTitle: 'Apply the ORS ID changes',
        pre: 1
      },
      {
        method: 'GET',
        path: overseasSiteMatchRoutes.applyRegistration,
        pageTitle: 'Apply the ORS ID changes',
        pre: 1
      },
      {
        method: 'POST',
        path: overseasSiteMatchRoutes.applyRegistration,
        pageTitle: 'Apply the ORS ID changes',
        pre: 1
      },
      {
        method: 'POST',
        path: overseasSiteMatchRoutes.sendRegistrationAgain,
        pageTitle: 'Apply the ORS ID changes',
        pre: 1
      }
    ])
  })

  test('Should maintain plugin structure', () => {
    expect(overseasSiteMatchDecisions).toHaveProperty('plugin')
    expect(overseasSiteMatchDecisions.plugin).toHaveProperty('name')
    expect(overseasSiteMatchDecisions.plugin).toHaveProperty('register')
    expect(typeof overseasSiteMatchDecisions.plugin.register).toBe('function')
  })
})
