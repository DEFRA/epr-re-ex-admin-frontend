import { vi, beforeEach } from 'vitest'
import { createServer } from '#server/server.js'
import { config } from '#config/config.js'
import { statusCodes } from '#server/common/constants/status-codes.js'
import { mockUserSession } from '#server/common/test-helpers/fixtures.js'
import { getUserSession } from '#server/common/helpers/auth/get-user-session.js'
import { createMockOidcServer } from '#server/common/test-helpers/mock-oidc.js'
import { getCsrfToken } from '#server/common/test-helpers/csrf-helper.js'
import { http, server as mswServer, HttpResponse } from '#vite/setup-msw.js'
import * as cheerio from 'cheerio'

vi.mock('#server/common/helpers/auth/get-user-session.js', () => ({
  getUserSession: vi.fn().mockReturnValue(null)
}))

describe('public-register', () => {
  const backendUrl = config.get('eprBackendUrl')
  let server

  beforeAll(async () => {
    createMockOidcServer()
    server = await createServer()
    await server.initialize()
  })

  afterAll(async () => {
    await server.stop({ timeout: 0 })
  })

  /** The years the backend says the register can be shown for. */
  const stubYears = (years = [2026, 2025]) => {
    mswServer.use(
      http.get(`${backendUrl}/waste-records/years`, () =>
        HttpResponse.json({ years: years.map((year) => ({ year })) })
      )
    )
  }

  describe('GET /public-register', () => {
    describe('When user is unauthenticated', () => {
      beforeEach(() => {
        vi.mocked(getUserSession).mockResolvedValue(null)
      })

      test('Should return unauthorised status code', async () => {
        const { result, statusCode } = await server.inject({
          method: 'GET',
          url: '/public-register'
        })

        expect(statusCode).toBe(statusCodes.unauthorised)
        expect(result).toEqual(expect.stringContaining('Unauthorised'))
      })
    })

    describe('When user is authenticated', () => {
      beforeEach(() => {
        vi.mocked(getUserSession).mockResolvedValue(mockUserSession)
        stubYears()
      })

      test('Should redirect to a year when the URL names none', async () => {
        const { statusCode, headers } = await server.inject({
          method: 'GET',
          url: '/public-register',
          auth: {
            strategy: 'session',
            credentials: mockUserSession
          }
        })

        expect(statusCode).toBe(302)
        expect(headers.location).toMatch(/^\/public-register\?year=202[56]$/)
      })

      test('Should offer the years with the asked one selected, and download that year', async () => {
        const { result } = await server.inject({
          method: 'GET',
          url: '/public-register?year=2025',
          auth: {
            strategy: 'session',
            credentials: mockUserSession
          }
        })

        const $ = cheerio.load(result)
        expect(
          $('select#year option')
            .map((_, option) => $(option).attr('value'))
            .get()
        ).toEqual(['2026', '2025'])
        expect($('select#year option:selected').attr('value')).toBe('2025')
        expect($('form[method="POST"]').attr('action')).toBe(
          '/public-register?year=2025'
        )
      })

      test('Should return OK and render page with heading', async () => {
        const { result, statusCode } = await server.inject({
          method: 'GET',
          url: '/public-register?year=2026',
          auth: {
            strategy: 'session',
            credentials: mockUserSession
          }
        })

        expect(statusCode).toBe(statusCodes.ok)

        const $ = cheerio.load(result)
        expect($('h1').text()).toContain('Public register')
      })

      test('Should describe the register for the selected year', async () => {
        const { result, statusCode } = await server.inject({
          method: 'GET',
          url: '/public-register?year=2026',
          auth: {
            strategy: 'session',
            credentials: mockUserSession
          }
        })

        expect(statusCode).toBe(statusCodes.ok)

        const $ = cheerio.load(result)
        expect($('.govuk-body').text()).toContain(
          'The public register for 2026 lists the registrations approved at any point in 2026, with their 2026 accreditations.'
        )
      })

      test('Should render page with download button', async () => {
        const { result, statusCode } = await server.inject({
          method: 'GET',
          url: '/public-register?year=2026',
          auth: {
            strategy: 'session',
            credentials: mockUserSession
          }
        })

        expect(statusCode).toBe(statusCodes.ok)

        const $ = cheerio.load(result)
        expect($('form[method="POST"] button.govuk-button').text().trim()).toBe(
          'Download public register'
        )
      })

      test('Should render the download button for a read-only user', async () => {
        const readOnlySession = {
          ...mockUserSession,
          scopes: ['admin.read']
        }
        vi.mocked(getUserSession).mockResolvedValue(readOnlySession)

        const { result, statusCode } = await server.inject({
          method: 'GET',
          url: '/public-register?year=2026',
          auth: {
            strategy: 'session',
            credentials: readOnlySession
          }
        })

        expect(statusCode).toBe(statusCodes.ok)

        const $ = cheerio.load(result)
        expect($('form[method="POST"] button.govuk-button').text().trim()).toBe(
          'Download public register'
        )
      })

      test('Should have navigation item for public register', async () => {
        const { result, statusCode } = await server.inject({
          method: 'GET',
          url: '/public-register?year=2026',
          auth: {
            strategy: 'session',
            credentials: mockUserSession
          }
        })

        expect(statusCode).toBe(statusCodes.ok)

        const $ = cheerio.load(result)
        const navLink = $('a[href="/public-register"]')
        expect(navLink.length).toBeGreaterThan(0)
      })
    })
  })

  describe('POST /public-register', () => {
    describe('When user is unauthenticated', () => {
      beforeEach(() => {
        vi.mocked(getUserSession).mockResolvedValue(null)
      })

      test('Should return unauthorised status code', async () => {
        const { result, statusCode } = await server.inject({
          method: 'POST',
          url: '/public-register',
          payload: {}
        })

        expect(statusCode).toBe(statusCodes.unauthorised)
        expect(result).toEqual(expect.stringContaining('Unauthorised'))
      })
    })

    describe('When user is authenticated', () => {
      beforeEach(() => {
        stubYears()
      })

      test('Should return CSV file for the asked year', async () => {
        vi.mocked(getUserSession).mockResolvedValue(mockUserSession)

        const mockDownloadUrl =
          'https://epr-bucket.s3.eu-west-2.amazonaws.com/public-register.csv?signed=abc123'
        const mockCsvContent = 'name,status\nOrg1,approved\nOrg2,pending'

        /** @type {string[]} */
        const generatedYears = []

        mswServer.use(
          http.post(
            `${backendUrl}/v1/public-register/:year/generate`,
            ({ params }) => {
              generatedYears.push(String(params.year))
              return HttpResponse.json(
                {
                  status: 'generated',
                  downloadUrl: mockDownloadUrl,
                  generatedAt: '2026-01-26T14:15:30.123Z',
                  expiresAt: '2026-01-26T15:15:30.123Z'
                },
                { status: 201 }
              )
            }
          ),
          http.get(
            'https://epr-bucket.s3.eu-west-2.amazonaws.com/public-register.csv',
            () => {
              return new HttpResponse(mockCsvContent, {
                status: 200,
                headers: { 'Content-Type': 'text/csv' }
              })
            }
          )
        )

        const { cookie, crumb } = await getCsrfToken(
          server,
          '/public-register?year=2026',
          { strategy: 'session', credentials: mockUserSession }
        )

        const { statusCode, headers, payload } = await server.inject({
          method: 'POST',
          url: '/public-register?year=2026',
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
          'attachment; filename="public-register-2026.csv"'
        )
        expect(payload).toBe(mockCsvContent)
        expect(generatedYears).toEqual(['2026'])
      })

      test('Should redirect back to GET with error on backend failure', async () => {
        vi.mocked(getUserSession).mockResolvedValue(mockUserSession)

        mswServer.use(
          http.post(`${backendUrl}/v1/public-register/:year/generate`, () => {
            return HttpResponse.json(
              { message: 'Generation failed' },
              { status: 500 }
            )
          })
        )

        const { cookie, crumb } = await getCsrfToken(
          server,
          '/public-register?year=2026',
          { strategy: 'session', credentials: mockUserSession }
        )

        const { statusCode, headers } = await server.inject({
          method: 'POST',
          url: '/public-register?year=2026',
          headers: { cookie },
          payload: { crumb },
          auth: {
            strategy: 'session',
            credentials: mockUserSession
          }
        })

        expect(statusCode).toBe(302)
        expect(headers.location).toBe('/public-register?year=2026')
      })
    })
  })
})
