import * as cheerio from 'cheerio'
import { vi } from 'vitest'

import { config } from '#config/config.js'
import { statusCodes } from '#server/common/constants/status-codes.js'
import { getUserSession } from '#server/common/helpers/auth/get-user-session.js'
import { getCsrfToken } from '#server/common/test-helpers/csrf-helper.js'
import { mockUserSession } from '#server/common/test-helpers/fixtures.js'
import { createMockOidcServer } from '#server/common/test-helpers/mock-oidc.js'
import { createServer } from '#server/server.js'
import { HttpResponse, http, server as mswServer } from '#vite/setup-msw.js'

vi.mock('#server/common/helpers/auth/get-user-session.js', () => ({
  getUserSession: vi.fn().mockReturnValue(null)
}))

vi.mock('#server/common/helpers/fetch-waste-record-years.js', () => ({
  fetchWasteRecordYears: vi.fn().mockResolvedValue(['2026', '2025'])
}))

describe('ors-upload download integration', () => {
  const backendUrl = config.get('eprBackendUrl')
  const pagePath = '/overseas-sites?year=2026'
  const readOnlySession = { ...mockUserSession, scopes: ['admin.read'] }
  let server

  beforeAll(async () => {
    createMockOidcServer()
    server = await createServer()
    await server.initialize()
  })

  afterAll(async () => {
    await server.stop({ timeout: 0 })
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  const stubListResponse = (rows = []) => {
    const backendCalls = []

    mswServer.use(
      http.get(`${backendUrl}/v1/admin/overseas-sites`, ({ request }) => {
        const url = new URL(request.url)
        backendCalls.push(url)
        const isAllRequest = url.searchParams.get('all') === 'true'

        if (isAllRequest) {
          return HttpResponse.json({
            rows,
            pagination: {
              page: 1,
              pageSize: rows.length || 50,
              totalItems: rows.length,
              totalPages: rows.length ? 1 : 0,
              hasNextPage: false,
              hasPreviousPage: false
            }
          })
        }

        return HttpResponse.json({
          rows,
          pagination: {
            page: 1,
            pageSize: 50,
            totalItems: rows.length,
            totalPages: rows.length ? 1 : 0,
            hasNextPage: false,
            hasPreviousPage: false
          }
        })
      })
    )

    return backendCalls
  }

  const mockRows = [
    {
      orgId: 500001,
      registrationNumber: 'R25SR5000010001PA',
      accreditationNumber: 'ACC5000010001',
      orsId: '001',
      packagingWasteCategory: 'paper',
      destinationCountry: 'France',
      overseasReprocessorName: 'Alpha Reprocessor',
      addressLine1: '1 Rue de Test',
      addressLine2: null,
      cityOrTown: 'Paris',
      stateProvinceOrRegion: null,
      postcode: null,
      coordinates: null,
      validFrom: '2025-04-01T00:00:00.000Z'
    }
  ]

  describe('GET /overseas-sites', () => {
    describe('When user is unauthenticated', () => {
      beforeEach(() => {
        vi.mocked(getUserSession).mockResolvedValue(null)
      })

      test('Should return unauthorised status code', async () => {
        const { statusCode } = await server.inject({
          method: 'GET',
          url: pagePath
        })

        expect(statusCode).toBe(statusCodes.unauthorised)
      })
    })

    describe('When user is authenticated', () => {
      beforeEach(() => {
        vi.mocked(getUserSession).mockResolvedValue(mockUserSession)
      })

      test('Should render upload at the top and download below the table', async () => {
        stubListResponse(mockRows)

        const { result, statusCode } = await server.inject({
          method: 'GET',
          url: pagePath,
          auth: {
            strategy: 'session',
            credentials: mockUserSession
          }
        })

        expect(statusCode).toBe(statusCodes.ok)

        const $ = cheerio.load(result)
        const buttonGroup = $('.govuk-button-group').first()
        const table = $('table').first()
        const downloadForm = $('form[method="POST"]').first()

        expect(buttonGroup.text()).toContain('Upload ORS workbooks')
        expect(buttonGroup.text()).not.toContain('Download CSV')
        expect(
          buttonGroup.find('a[href="/overseas-sites/imports"]')
        ).toHaveLength(1)
        expect(buttonGroup.find('form[method="POST"]')).toHaveLength(0)

        expect(table).toHaveLength(1)
        expect(downloadForm).toHaveLength(1)
        expect(downloadForm.text()).toContain('Download CSV')
        expect(
          downloadForm.find('button.govuk-button--secondary')
        ).toHaveLength(0)
        expect(result.indexOf('</table>')).toBeLessThan(
          result.indexOf('<form method="POST"')
        )
      })

      test('Should render registration number search form and preserve the current value', async () => {
        stubListResponse(mockRows)

        const { result, statusCode } = await server.inject({
          method: 'GET',
          url: '/overseas-sites?year=2026&registrationNumber=REG-123',
          auth: {
            strategy: 'session',
            credentials: mockUserSession
          }
        })

        expect(statusCode).toBe(statusCodes.ok)

        const $ = cheerio.load(result)
        expect($('form.app-filters').attr('method')).toBe('get')
        expect($('input[name="registrationNumber"]').val()).toBe('REG-123')
        expect($('a.govuk-button--inverse').attr('href')).toBe(
          '/overseas-sites?year=2026'
        )
      })

      test('Should show the year the URL names and ask the backend for it', async () => {
        const backendCalls = stubListResponse(mockRows)

        const { result, statusCode } = await server.inject({
          method: 'GET',
          url: '/overseas-sites?year=2025',
          auth: {
            strategy: 'session',
            credentials: mockUserSession
          }
        })

        expect(statusCode).toBe(statusCodes.ok)
        expect(backendCalls.map((url) => url.searchParams.get('year'))).toEqual(
          ['2025']
        )

        const $ = cheerio.load(result)
        expect($('form.app-filters select[name="year"]').val()).toBe('2025')
        expect($('form[method="POST"]').attr('action')).toBe(
          '/overseas-sites?year=2025'
        )
      })

      test('Should hide download action when there are no overseas sites', async () => {
        stubListResponse([])

        const { result, statusCode } = await server.inject({
          method: 'GET',
          url: pagePath,
          auth: {
            strategy: 'session',
            credentials: mockUserSession
          }
        })

        expect(statusCode).toBe(statusCodes.ok)

        const $ = cheerio.load(result)
        const buttonGroup = $('.govuk-button-group').first()

        expect(buttonGroup.text()).toContain('Upload ORS workbooks')
        expect(buttonGroup.text()).not.toContain('Download CSV')
        expect(buttonGroup.find('form[method="POST"]')).toHaveLength(0)
      })

      test('Should hide the upload action when the user only has admin.read scope', async () => {
        stubListResponse(mockRows)
        vi.mocked(getUserSession).mockResolvedValue(readOnlySession)

        const { result, statusCode } = await server.inject({
          method: 'GET',
          url: pagePath,
          auth: {
            strategy: 'session',
            credentials: readOnlySession
          }
        })

        expect(statusCode).toBe(statusCodes.ok)

        const $ = cheerio.load(result)
        expect(result).not.toContain('Upload ORS workbooks')
        expect($('a[href="/overseas-sites/imports"]')).toHaveLength(0)
      })

      test('Should link to the matching page for a user who can read the decisions', async () => {
        stubListResponse(mockRows)

        const { result } = await server.inject({
          method: 'GET',
          url: pagePath,
          auth: {
            strategy: 'session',
            credentials: mockUserSession
          }
        })

        const $ = cheerio.load(result)
        expect($('a[href^="/overseas-sites/matches"]').text()).toBe(
          "Match these sites with the registration service's"
        )
      })

      test('Should not link to the matching page for a user who cannot read the decisions', async () => {
        stubListResponse(mockRows)
        vi.mocked(getUserSession).mockResolvedValue(readOnlySession)

        const { result } = await server.inject({
          method: 'GET',
          url: pagePath,
          auth: {
            strategy: 'session',
            credentials: readOnlySession
          }
        })

        const $ = cheerio.load(result)
        expect($('a[href^="/overseas-sites/matches"]')).toHaveLength(0)
      })
    })
  })

  describe('POST /overseas-sites', () => {
    describe('When user is unauthenticated', () => {
      beforeEach(() => {
        vi.mocked(getUserSession).mockResolvedValue(null)
      })

      test('Should return unauthorised status code', async () => {
        const { statusCode } = await server.inject({
          method: 'POST',
          url: pagePath,
          payload: {}
        })

        expect(statusCode).toBe(statusCodes.unauthorised)
      })
    })

    describe('When user is authenticated', () => {
      beforeEach(() => {
        vi.mocked(getUserSession).mockResolvedValue(mockUserSession)
      })

      test('Should return CSV file on successful request', async () => {
        stubListResponse(mockRows)

        const { cookie, crumb } = await getCsrfToken(server, pagePath, {
          strategy: 'session',
          credentials: mockUserSession
        })

        const { statusCode, headers, payload } = await server.inject({
          method: 'POST',
          url: pagePath,
          headers: { cookie },
          payload: { crumb },
          auth: {
            strategy: 'session',
            credentials: mockUserSession
          }
        })

        expect(statusCode).toBe(statusCodes.ok)
        expect(headers['content-type']).toContain('text/csv')
        expect(headers['content-disposition']).toBe(
          'attachment; filename="overseas-reprocessing-sites-2026.csv"'
        )
        expect(payload).toContain('Org ID,Registration Number')
        expect(payload).toContain('Alpha Reprocessor')
        expect(payload).toContain('1 April 2025')
      })

      test('Should show a plain error on the list page on backend failure', async () => {
        mswServer.use(
          http.get(`${backendUrl}/v1/admin/overseas-sites`, ({ request }) => {
            const url = new URL(request.url)

            if (url.searchParams.get('all') === 'true') {
              return HttpResponse.json(
                { message: 'Backend download failure' },
                { status: statusCodes.internalServerError }
              )
            }

            return HttpResponse.json({
              rows: mockRows,
              pagination: {
                page: 1,
                pageSize: 50,
                totalItems: mockRows.length,
                totalPages: 1,
                hasNextPage: false,
                hasPreviousPage: false
              }
            })
          })
        )

        const { cookie, crumb } = await getCsrfToken(server, pagePath, {
          strategy: 'session',
          credentials: mockUserSession
        })

        const { statusCode, headers } = await server.inject({
          method: 'POST',
          url: pagePath,
          headers: { cookie },
          payload: { crumb },
          auth: {
            strategy: 'session',
            credentials: mockUserSession
          }
        })

        expect(statusCode).toBe(302)
        expect(headers.location).toBe('/overseas-sites?year=2026')

        const page = await server.inject({
          method: 'GET',
          url: headers.location,
          headers: { cookie },
          auth: { strategy: 'session', credentials: mockUserSession }
        })

        const errorSummary = cheerio.load(page.result)('.govuk-error-summary')
        expect(errorSummary.text()).toContain(
          'There was a problem downloading the overseas reprocessing site data. Please try again.'
        )
        expect(errorSummary.text()).not.toContain('Backend download failure')
      })

      test('Should reject request without CSRF token', async () => {
        stubListResponse(mockRows)

        const { statusCode } = await server.inject({
          method: 'POST',
          url: pagePath,
          payload: {},
          auth: {
            strategy: 'session',
            credentials: mockUserSession
          }
        })

        expect(statusCode).toBe(statusCodes.forbidden)
      })
    })
  })

  describe('POST /overseas-sites/registration-service', () => {
    const downloadPath = '/overseas-sites/registration-service'
    const registrationServiceUrl = `${backendUrl}/v1/admin/registration-service/overseas-sites`

    const postDownload = async (session) => {
      const { cookie, crumb } = await getCsrfToken(server, pagePath, {
        strategy: 'session',
        credentials: session
      })

      const response = await server.inject({
        method: 'POST',
        url: downloadPath,
        headers: { cookie },
        payload: { crumb },
        auth: { strategy: 'session', credentials: session }
      })

      return { cookie, response }
    }

    test('Should return unauthorised status code when user is unauthenticated', async () => {
      vi.mocked(getUserSession).mockResolvedValue(null)

      const { statusCode } = await server.inject({
        method: 'POST',
        url: downloadPath,
        payload: {}
      })

      expect(statusCode).toBe(statusCodes.unauthorised)
    })

    test('Should offer the download on the overseas sites page to a read-only admin', async () => {
      stubListResponse([])
      vi.mocked(getUserSession).mockResolvedValue(readOnlySession)

      const { result } = await server.inject({
        method: 'GET',
        url: pagePath,
        auth: { strategy: 'session', credentials: readOnlySession }
      })

      const $ = cheerio.load(result)
      const form = $(`form[action="${downloadPath}"]`)
      expect(form.attr('method')).toBe('POST')
      expect(form.text()).toContain('Download registration service CSV')
    })

    test('Should return the registration service sites as a CSV to a read-only admin', async () => {
      stubListResponse([])
      vi.mocked(getUserSession).mockResolvedValue(readOnlySession)
      mswServer.use(
        http.get(registrationServiceUrl, () =>
          HttpResponse.json({
            rows: [
              {
                orgId: 500001,
                registrationNumber: 'R25SR5000010001PA',
                packagingWasteCategory: 'paper',
                year: 2027,
                applicationReference: 'APP-123',
                applicationStatus: 'submitted',
                accreditationNumber: null,
                siteId: 7,
                orsId: '001',
                selected: true,
                overseasReprocessorName: 'Alpha Reprocessor',
                formattedAddress: null,
                destinationCountry: 'France',
                addressLine1: null,
                addressLine2: null,
                cityOrTown: null,
                coordinates: null
              }
            ]
          })
        )
      )

      const {
        response: { statusCode, headers, payload }
      } = await postDownload(readOnlySession)

      expect(statusCode).toBe(statusCodes.ok)
      expect(headers['content-type']).toContain('text/csv')
      expect(headers['content-disposition']).toBe(
        'attachment; filename="overseas-reprocessing-sites-registration-service.csv"'
      )
      expect(payload).toContain('Application reference,Application status')
      expect(payload).toContain('APP-123,submitted,2027,Yes,7')
    })

    test.each([
      [
        statusCodes.badGateway,
        'The registration service did not respond. Please try again later.'
      ],
      [
        statusCodes.serviceUnavailable,
        'The registration service is not available. Please try again later.'
      ]
    ])(
      'Should show the admin a plain error on the overseas sites page when the backend answers %i',
      async (status, message) => {
        stubListResponse(mockRows)
        vi.mocked(getUserSession).mockResolvedValue(mockUserSession)
        mswServer.use(
          http.get(registrationServiceUrl, () =>
            HttpResponse.json({ message: 'backend detail' }, { status })
          )
        )

        const { cookie, response: download } =
          await postDownload(mockUserSession)

        expect(download.statusCode).toBe(statusCodes.found)
        expect(download.headers.location).toBe('/overseas-sites')

        const page = await server.inject({
          method: 'GET',
          url: pagePath,
          headers: { cookie },
          auth: { strategy: 'session', credentials: mockUserSession }
        })

        const $ = cheerio.load(page.result)
        expect($('.govuk-error-summary').text()).toContain(message)
      }
    )
  })

  describe('GET /overseas-sites/imports', () => {
    const uploadPath = '/overseas-sites/imports'

    test('Should return 403 when user lacks admin.write scope', async () => {
      vi.mocked(getUserSession).mockResolvedValue(readOnlySession)

      const { statusCode, result } = await server.inject({
        method: 'GET',
        url: uploadPath,
        auth: {
          strategy: 'session',
          credentials: readOnlySession
        }
      })

      expect(statusCode).toBe(statusCodes.forbidden)
      expect(result).toContain('You do not have permission')
    })

    test('Should allow access when user has admin.write scope', async () => {
      vi.mocked(getUserSession).mockResolvedValue(mockUserSession)

      mswServer.use(
        http.post(`${backendUrl}/v1/overseas-sites/imports`, () =>
          HttpResponse.json({ uploadUrl: 'https://example.test/upload/123' })
        )
      )

      const { statusCode, result } = await server.inject({
        method: 'GET',
        url: uploadPath,
        auth: {
          strategy: 'session',
          credentials: mockUserSession
        }
      })

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toContain('Upload ORS workbooks')
      expect(result).toContain('example.test/upload/123')
    })
  })

  describe('GET /overseas-sites/imports/{importId}', () => {
    const importId = '8e76e280-dbd2-4d36-9679-c1f6adc31f6b'
    const statusPath = `/overseas-sites/imports/${importId}`

    const stubStatus = (status) =>
      mswServer.use(
        http.get(`${backendUrl}/v1/overseas-sites/imports/${importId}`, () =>
          HttpResponse.json({ status, files: [] })
        )
      )

    test('Should link back to /overseas-sites/imports on failure when user has admin.write', async () => {
      stubStatus('failed')
      vi.mocked(getUserSession).mockResolvedValue(mockUserSession)

      const { result, statusCode } = await server.inject({
        method: 'GET',
        url: statusPath,
        auth: {
          strategy: 'session',
          credentials: mockUserSession
        }
      })

      expect(statusCode).toBe(statusCodes.ok)

      const $ = cheerio.load(result)
      expect($('a[href="/overseas-sites/imports"]')).toHaveLength(1)
      expect(result).toContain('Return to ORS uploads')
    })

    test('Should link back to /overseas-sites on failure when user only has admin.read', async () => {
      stubStatus('failed')
      vi.mocked(getUserSession).mockResolvedValue(readOnlySession)

      const { result, statusCode } = await server.inject({
        method: 'GET',
        url: statusPath,
        auth: {
          strategy: 'session',
          credentials: readOnlySession
        }
      })

      expect(statusCode).toBe(statusCodes.ok)

      const $ = cheerio.load(result)
      expect($('a[href="/overseas-sites/imports"]')).toHaveLength(0)
      expect($('a[href="/overseas-sites"]').length).toBeGreaterThanOrEqual(1)
      expect(result).toContain('Back to overseas sites')
      expect(result).not.toContain('Return to ORS uploads')
    })
  })
})
