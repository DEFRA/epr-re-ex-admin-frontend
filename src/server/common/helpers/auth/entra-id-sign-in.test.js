import { vi, afterEach, beforeEach, describe, test, expect } from 'vitest'
import { createOidcConfig, postLogin } from '@defra/hapi-auth-oidc'
import { allowInsecureRequests } from 'openid-client'
import { config } from '#config/config.js'
import { asRequest, asToolkit } from '#server/common/test-helpers/fixtures.js'
import {
  ENTRA_ID_SIGN_IN_COOKIE,
  RETURN_TO_COOKIE,
  completeSignIn,
  registerEntraIdSignIn,
  rememberReturnTo,
  takeReturnTo
} from './entra-id-sign-in.js'
import { verifyToken } from './verify-token.js'

vi.mock('@defra/hapi-auth-oidc')
vi.mock('./verify-token.js')

describe('#entraIdSignIn', () => {
  const h = { state: vi.fn(), unstate: vi.fn() }

  beforeEach(() => {
    vi.resetAllMocks()
  })

  describe('registerEntraIdSignIn', () => {
    const server = { state: vi.fn() }
    const wellKnownKey = 'entraId.oidcWellKnownConfigurationUrl'
    const wellKnownUrl = config.get(wellKnownKey)

    afterEach(() => {
      config.set(wellKnownKey, wellKnownUrl)
    })

    test.each([
      {
        url: 'https://login.example.test/.well-known/openid-configuration',
        options: {}
      },
      {
        url: 'http://entra-stub:3010/.well-known/openid-configuration',
        options: { execute: [allowInsecureRequests] }
      }
    ])('Should discover $url with $options', async ({ url, options }) => {
      config.set(wellKnownKey, url)

      await registerEntraIdSignIn(/** @type {any} */ (server))

      expect(createOidcConfig).toHaveBeenCalledWith(
        expect.objectContaining({
          discoveryUri: url,
          discoveryRequestOptions: options
        })
      )
    })

    test('Should send the client secret to Entra ID', async () => {
      await registerEntraIdSignIn(/** @type {any} */ (server))

      const { authProvider } = vi.mocked(createOidcConfig).mock.calls[0][0]
      await expect(authProvider.getCredentials()).resolves.toBe(
        config.get('entraId.clientSecret')
      )
    })
  })

  describe('completeSignIn', () => {
    const signInState = { codeVerifier: 'verifier', state: 'state' }

    beforeEach(() => {
      vi.mocked(postLogin).mockResolvedValue({
        accessToken: 'access-token',
        refreshToken: 'refresh-token',
        idToken: 'id-token',
        expiresIn: 3600,
        claims: {}
      })
      vi.mocked(verifyToken).mockResolvedValue({
        oid: 'user-id',
        name: '  Jane Smith ',
        preferred_username: 'jane@example.test',
        login_hint: 'hint',
        exp: 0
      })
    })

    test('Should exchange the posted code using the state kept at sign in', async () => {
      await completeSignIn(
        asRequest({
          state: { [ENTRA_ID_SIGN_IN_COOKIE]: signInState },
          payload: { code: 'the-code', state: 'state' }
        }),
        asToolkit(h)
      )

      const { currentUrl, ...rest } = vi.mocked(postLogin).mock.calls[0][0]
      expect(currentUrl.href).toBe(
        `${config.get('appBaseUrl')}/auth/callback?code=the-code&state=state`
      )
      expect(rest).toMatchObject(signInState)
      expect(h.unstate).toHaveBeenCalledWith(ENTRA_ID_SIGN_IN_COOKIE)
    })

    test('Should return the profile from the access token', async () => {
      const credentials = await completeSignIn(
        asRequest({
          state: { [ENTRA_ID_SIGN_IN_COOKIE]: signInState },
          payload: {}
        }),
        asToolkit(h)
      )

      expect(credentials).toEqual({
        profile: {
          id: 'user-id',
          email: 'jane@example.test',
          displayName: 'Jane Smith',
          loginHint: 'hint'
        },
        token: 'access-token',
        refreshToken: 'refresh-token'
      })
      expect(verifyToken).toHaveBeenCalledWith('access-token')
    })

    test('Should give an empty display name when the token has no name', async () => {
      vi.mocked(verifyToken).mockResolvedValue({
        oid: 'user-id',
        preferred_username: 'jane@example.test',
        exp: 0
      })

      const { profile } = await completeSignIn(
        asRequest({ state: {}, payload: null }),
        asToolkit(h)
      )

      expect(profile.displayName).toBe('')
    })

    test('Should fail without the sign in state', async () => {
      vi.mocked(postLogin).mockRejectedValue(new Error('Missing state'))

      await expect(
        completeSignIn(asRequest({ state: {}, payload: null }), asToolkit(h))
      ).rejects.toThrow('Missing state')
      expect(postLogin).toHaveBeenCalledWith(
        expect.objectContaining({ state: undefined, codeVerifier: undefined })
      )
    })
  })

  describe('rememberReturnTo', () => {
    test('Should remember the page the user came from', () => {
      rememberReturnTo(
        asRequest({
          info: { referrer: 'http://localhost/organisations?search=a#top' }
        }),
        asToolkit(h)
      )

      expect(h.state).toHaveBeenCalledWith(
        RETURN_TO_COOKIE,
        '/organisations?search=a#top'
      )
    })

    test.each(['', 'http://localhost/auth/callback'])(
      'Should remember nothing when the referrer is "%s"',
      (referrer) => {
        rememberReturnTo(asRequest({ info: { referrer } }), asToolkit(h))

        expect(h.state).not.toHaveBeenCalled()
      }
    )
  })

  test('takeReturnTo should return the remembered page once', () => {
    const returnTo = takeReturnTo(
      asRequest({ state: { [RETURN_TO_COOKIE]: '/organisations' } }),
      asToolkit(h)
    )

    expect(returnTo).toBe('/organisations')
    expect(h.unstate).toHaveBeenCalledWith(RETURN_TO_COOKIE)
  })
})
