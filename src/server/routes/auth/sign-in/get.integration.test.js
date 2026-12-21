import { beforeEach, vi } from 'vitest'
import { config } from '#config/config.js'
import { createServer } from '#server/server.js'
import { statusCodes } from '#server/common/constants/status-codes.js'
import { metrics } from '#server/common/helpers/metrics/index.js'
import { ENTRA_ID_SIGN_IN_COOKIE } from '#server/common/helpers/auth/entra-id-sign-in.js'
import {
  createMockOidcServer,
  mockOidcResponse
} from '#server/common/test-helpers/mock-oidc.js'

vi.spyOn(metrics.signIn, 'attempted').mockResolvedValue()

describe('GET /auth/sign-in', () => {
  let server

  beforeEach(async () => {
    createMockOidcServer()
    server = await createServer()
    await server.initialize()
  })

  afterEach(async () => {
    await server.stop({ timeout: 0 })
    vi.clearAllMocks()
  })

  describe('on sign in', () => {
    let response
    let authorizeUrl

    beforeEach(async () => {
      response = await server.inject({
        method: 'GET',
        url: '/auth/sign-in'
      })
      authorizeUrl = new URL(response.headers['location'])
    })

    it('redirects to Entra ID', () => {
      expect(response.statusCode).toBe(statusCodes.found)
      expect(`${authorizeUrl.origin}${authorizeUrl.pathname}`).toBe(
        mockOidcResponse.authorization_endpoint
      )
    })

    it('asks Entra ID to post the code back to the callback', () => {
      expect(authorizeUrl.searchParams.get('response_mode')).toBe('form_post')
      expect(authorizeUrl.searchParams.get('redirect_uri')).toBe(
        `${config.get('appBaseUrl')}/auth/callback`
      )
    })

    it('asks Entra ID which account to use', () => {
      expect(authorizeUrl.searchParams.get('prompt')).toBe('select_account')
    })

    it('keeps the sign in state in a Lax cookie that local http can send outside production', () => {
      const signInCookie = [response.headers['set-cookie']]
        .flat()
        .find((cookie) => cookie.startsWith(`${ENTRA_ID_SIGN_IN_COOKIE}=`))

      expect(signInCookie).toContain('SameSite=Lax')
      expect(signInCookie).not.toContain('Secure')
    })

    it('records sign in attempt metric', () => {
      expect(metrics.signIn.attempted).toHaveBeenCalledTimes(1)
    })
  })
})
