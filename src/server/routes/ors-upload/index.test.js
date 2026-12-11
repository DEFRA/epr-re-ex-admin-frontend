import { vi, beforeEach, describe, test, expect } from 'vitest'
import { orsUpload } from './index.js'
import { orsUploadRoutes } from './constants.js'

describe('#ors-upload routes plugin', () => {
  const mockServer = {
    route: vi.fn()
  }

  beforeEach(() => {
    vi.clearAllMocks()
  })

  test('Should have correct plugin name', () => {
    expect(orsUpload.plugin.name).toBe('ors-upload')
  })

  test('Should register routes', () => {
    orsUpload.plugin.register(mockServer)

    expect(mockServer.route).toHaveBeenCalledTimes(1)
    expect(mockServer.route).toHaveBeenCalledWith(expect.any(Array))
  })

  test('Should register upload and status routes', () => {
    orsUpload.plugin.register(mockServer)

    const registeredRoutes = mockServer.route.mock.calls[0][0]

    expect(registeredRoutes).toHaveLength(14)
    expect(registeredRoutes[0]).toMatchObject({
      method: 'GET',
      path: orsUploadRoutes.list,
      options: {
        app: { pageTitle: 'Overseas reprocessing sites' }
      }
    })

    expect(registeredRoutes[1]).toMatchObject({
      method: 'POST',
      path: orsUploadRoutes.list
    })

    expect(registeredRoutes[2]).toMatchObject({
      method: 'GET',
      path: orsUploadRoutes.uploads,
      options: {
        app: { pageTitle: 'Upload ORS workbooks' }
      }
    })

    expect(registeredRoutes[3]).toMatchObject({
      method: 'GET',
      path: orsUploadRoutes.uploadStatus,
      options: {
        app: { pageTitle: 'ORS upload status' }
      }
    })

    expect(registeredRoutes[4]).toMatchObject({
      method: 'POST',
      path: orsUploadRoutes.registrationServiceDownload
    })
    expect(registeredRoutes[4]).not.toHaveProperty('options.pre')

    expect(registeredRoutes[5]).toMatchObject({
      method: 'GET',
      path: orsUploadRoutes.matches,
      options: {
        app: {
          pageTitle:
            'Overseas reprocessing sites matched with the registration service'
        }
      }
    })
    expect(registeredRoutes[5].options.pre).toHaveLength(1)

    expect(registeredRoutes[6]).toMatchObject({
      method: 'GET',
      path: orsUploadRoutes.orsIdChanges,
      options: {
        app: {
          pageTitle:
            'Overseas reprocessing sites matched with the registration service'
        }
      }
    })
    expect(registeredRoutes[6].options.pre).toHaveLength(1)

    expect(
      registeredRoutes.slice(10).map(({ method, path, options }) => ({
        method,
        path,
        pageTitle: options.app.pageTitle,
        pre: options.pre.length
      }))
    ).toEqual([
      {
        method: 'GET',
        path: orsUploadRoutes.apply,
        pageTitle: 'Apply the ORS ID changes',
        pre: 1
      },
      {
        method: 'GET',
        path: orsUploadRoutes.applyRegistration,
        pageTitle: 'Apply the ORS ID changes',
        pre: 1
      },
      {
        method: 'POST',
        path: orsUploadRoutes.applyRegistration,
        pageTitle: 'Apply the ORS ID changes',
        pre: 1
      },
      {
        method: 'POST',
        path: orsUploadRoutes.sendRegistrationAgain,
        pageTitle: 'Apply the ORS ID changes',
        pre: 1
      }
    ])
  })

  test('Should validate importId as a uuid on status route', async () => {
    orsUpload.plugin.register(mockServer)

    const registeredRoutes = mockServer.route.mock.calls[0][0]
    const statusRoute = registeredRoutes[3]
    const schema = statusRoute.options.validate.params

    await expect(
      schema.validateAsync({ importId: 'not-a-uuid' })
    ).rejects.toThrow()
    await expect(
      schema.validateAsync({ importId: '8e76e280-dbd2-4d36-9679-c1f6adc31f6b' })
    ).resolves.toMatchObject({
      importId: '8e76e280-dbd2-4d36-9679-c1f6adc31f6b'
    })
  })

  test('Should not apply route-level validation to overseas sites list query parameters', () => {
    orsUpload.plugin.register(mockServer)

    const registeredRoutes = mockServer.route.mock.calls[0][0]
    const listRoute = registeredRoutes[0]

    expect(listRoute.options).not.toHaveProperty('validate.query')
  })

  test('Should register route objects with handlers', () => {
    orsUpload.plugin.register(mockServer)

    const registeredRoutes = mockServer.route.mock.calls[0][0]

    expect(registeredRoutes[0]).toHaveProperty('handler')
    expect(registeredRoutes[1]).toHaveProperty('handler')
    expect(registeredRoutes[2]).toHaveProperty('handler')
    expect(registeredRoutes[3]).toHaveProperty('handler')
  })

  test('Should maintain plugin structure', () => {
    expect(orsUpload).toHaveProperty('plugin')
    expect(orsUpload.plugin).toHaveProperty('name')
    expect(orsUpload.plugin).toHaveProperty('register')
    expect(typeof orsUpload.plugin.register).toBe('function')
  })

  test('Should guard GET upload route with admin.write scope', () => {
    orsUpload.plugin.register(mockServer)

    const registeredRoutes = mockServer.route.mock.calls[0][0]
    const listRoute = registeredRoutes[0]
    const downloadRoute = registeredRoutes[1]
    const uploadRoute = registeredRoutes[2]
    const statusRoute = registeredRoutes[3]

    expect(uploadRoute.options.pre).toHaveLength(1)
    expect(uploadRoute.options.pre[0]).toEqual(
      expect.objectContaining({ method: expect.any(Function) })
    )

    expect(listRoute).not.toHaveProperty('options.pre')
    expect(downloadRoute).not.toHaveProperty('options.pre')
    expect(statusRoute).not.toHaveProperty('options.pre')
  })
})
