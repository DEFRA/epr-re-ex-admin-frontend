import { vi } from 'vitest'
import { config } from '#config/config.js'
import { createServer } from '#server/server.js'
import { randomUUID } from 'node:crypto'
import { statusCodes } from '#server/common/constants/status-codes.js'
import {
  createMockOidcServer,
  mockOidcResponse,
  privateKey
} from '#server/common/test-helpers/mock-oidc.js'
import { metrics } from '#server/common/helpers/metrics/index.js'
import { http, server as mswServer, HttpResponse } from '#vite/setup-msw.js'
import Jwt from '@hapi/jwt'

const mock = {
  cdpAuditing: vi.fn()
}

vi.spyOn(metrics.signIn, 'success').mockResolvedValue()
vi.spyOn(metrics.signIn, 'failure').mockResolvedValue()

vi.mock('@defra/cdp-auditing', () => ({
  audit: (...args) => mock.cdpAuditing(...args)
}))

describe('POST /auth/callback', () => {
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

  /**
   * The form Entra ID posts the code back in
   * @param {Record<string, string | null>} fields
   * @param {string} [cookie]
   */
  const callbackPost = (fields, cookie) => ({
    method: 'POST',
    url: '/auth/callback',
    payload: new URLSearchParams(
      /** @type {Record<string, string>} */ (fields)
    ).toString(),
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      ...(cookie ? { cookie } : {})
    }
  })

  /**
   * @param {Record<string, unknown>} accessToken
   * @param {Response} [adminMeOverride]
   * @param {Record<string, string>} [signInHeaders]
   */
  const performSignInFlow = async (
    accessToken,
    adminMeOverride,
    signInHeaders = {}
  ) => {
    const signInResponse = await server.inject({
      method: 'GET',
      url: '/auth/sign-in',
      headers: signInHeaders
    })
    const ssoUrl = new URL(signInResponse.headers['location'])

    const cookies = [signInResponse.headers['set-cookie']]
      .flat()
      .map((setCookie) => setCookie.split(';')[0])
      .join('; ')

    const signJwt = (payload) =>
      Jwt.token.generate(
        payload,
        { key: privateKey, algorithm: 'RS256' },
        { header: { kid: 'test-key-id' } }
      )

    mswServer.use(
      http.post(mockOidcResponse.token_endpoint, () => {
        return HttpResponse.json({
          access_token: signJwt(accessToken),
          id_token: signJwt({
            sub: 'entra-subject',
            aud: config.get('entraId.clientId'),
            iss: mockOidcResponse.issuer,
            nonce: ssoUrl.searchParams.get('nonce'),
            exp: Math.floor(Date.now() / 1000) + 3600
          }),
          token_type: 'Bearer'
        })
      }),
      http.get(
        `${config.get('eprBackendUrl')}/v1/admin/me`,
        () =>
          adminMeOverride ??
          HttpResponse.json({
            scopes: ['admin.read', 'admin.write', 'admin.dlq.purge']
          })
      )
    )

    return await server.inject(
      callbackPost(
        { state: ssoUrl.searchParams.get('state'), code: randomUUID() },
        cookies
      )
    )
  }

  describe('on successful return from Entra ID', () => {
    const accessToken = {
      oid: 'user-id',
      preferred_username: 'user@email.com',
      aud: config.get('entraId.clientId'),
      iss: mockOidcResponse.issuer
    }

    it('redirects to home page', async () => {
      const response = await performSignInFlow(accessToken)
      expect(response.statusCode).toBe(statusCodes.found)
      expect(response.headers['location']).toEqual('/')
    })

    it('starts a session', async () => {
      const response = await performSignInFlow(accessToken)
      expect(String(response.headers['set-cookie'])).toContain('sid=')
    })

    it('redirects to the page the user was on when they chose to sign in', async () => {
      const response = await performSignInFlow(accessToken, undefined, {
        referer: `${config.get('appBaseUrl')}/organisations?search=ACME`
      })
      expect(response.statusCode).toBe(statusCodes.found)
      expect(response.headers['location']).toEqual('/organisations?search=ACME')
    })

    it('records sign in success metric', async () => {
      await performSignInFlow(accessToken)
      expect(metrics.signIn.success).toHaveBeenCalledTimes(1)
    })

    it('audits a successful sign in attempt', async () => {
      await performSignInFlow(accessToken)
      expect(mock.cdpAuditing).toHaveBeenCalledTimes(1)
      expect(mock.cdpAuditing).toHaveBeenCalledWith({
        event: {
          category: 'access',
          subCategory: 'sso',
          action: 'sign-in'
        },
        context: {},
        user: {
          id: 'user-id',
          email: 'user@email.com'
        }
      })
    })

    it.each([
      {
        accessToken: {
          ...accessToken,
          preferred_username: ''
        },
        expectedEmailAddress: ''
      },
      {
        accessToken: {
          ...accessToken,
          preferred_username: 'c@d.com'
        },
        expectedEmailAddress: 'c@d.com'
      },
      {
        accessToken: {
          ...accessToken,
          preferred_username: undefined
        },
        expectedEmailAddress: undefined
      }
    ])(
      'pulls the user email address from the token via preferred_username',
      async ({ accessToken, expectedEmailAddress }) => {
        await performSignInFlow(accessToken)
        expect(mock.cdpAuditing).toHaveBeenCalledWith(
          expect.objectContaining({
            user: { id: accessToken.oid, email: expectedEmailAddress }
          })
        )
      }
    )
  })

  describe('on unsuccessful attempt to invoke callback from Entra ID', () => {
    let response = {}

    beforeEach(async () => {
      // No sign in cookie, as after the back button or from a bot
      response = await server.inject(
        callbackPost({ state: 'unexpected', code: randomUUID() })
      )
    })

    it('renders unauthorised page', async () => {
      expect(response.statusCode).toBe(statusCodes.ok)
      expect(response.result).toContain(
        '<h1 class="govuk-heading-l">Unauthorised</h1>'
      )
    })

    it('records sign in failure metric', () => {
      expect(metrics.signIn.failure).toHaveBeenCalledTimes(1)
    })
  })

  describe('on a callback whose state does not match the sign in started', () => {
    let response = {}

    beforeEach(async () => {
      const signInResponse = await server.inject({
        method: 'GET',
        url: '/auth/sign-in'
      })
      const cookies = [signInResponse.headers['set-cookie']]
        .flat()
        .map((setCookie) => setCookie.split(';')[0])
        .join('; ')

      response = await server.inject(
        callbackPost({ state: 'another-state', code: randomUUID() }, cookies)
      )
    })

    it('renders unauthorised page without starting a session', () => {
      expect(response.statusCode).toBe(statusCodes.ok)
      expect(response.result).toContain(
        '<h1 class="govuk-heading-l">Unauthorised</h1>'
      )
      // @hapi/cookie's default session cookie name
      expect(String(response.headers['set-cookie'])).not.toContain('sid=')
    })
  })

  describe('on unverified access token received from Entra ID', () => {
    let response = {}

    beforeEach(async () => {
      response = await performSignInFlow({
        oid: 'user-id',
        preferred_username: 'user@email.com',
        aud: 'unexpected-audience',
        iss: mockOidcResponse.issuer
      })
    })

    it('renders unauthorised page', async () => {
      expect(response.statusCode).toBe(statusCodes.ok)
      expect(response.result).toContain(
        '<h1 class="govuk-heading-l">Unauthorised</h1>'
      )
    })

    it('records sign in failure metric', () => {
      expect(metrics.signIn.failure).toHaveBeenCalledTimes(1)
    })
  })
})
