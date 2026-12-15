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

describe('registration service download integration', () => {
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
    mswServer.use(
      http.get(`${backendUrl}/v1/admin/overseas-sites`, () =>
        HttpResponse.json({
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
      )
    )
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
})
