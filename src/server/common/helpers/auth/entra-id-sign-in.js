import { config } from '#config/config.js'
import { createOidcConfig, postLogin, preLogin } from '@defra/hapi-auth-oidc'
import { allowInsecureRequests } from 'openid-client' // NOSONAR: javascript:S1874 - see registerEntraIdSignIn
import { getScopesForAuth } from './get-scopes-for-auth.js'
import { verifyToken } from './verify-token.js'

/**
 * @import { ResponseObject, ResponseToolkit, Server } from '@hapi/hapi'
 * @import { Configuration } from 'openid-client'
 * @import { HapiRequest } from '#server/common/hapi-types.js'
 */

/**
 * @typedef {{
 *   profile: { id: string, email: string, displayName: string, loginHint?: string },
 *   token: string,
 *   refreshToken: string
 * }} EntraIdCredentials
 */

const CALLBACK_PATH = '/auth/callback'

/**
 * Entra ID posts the code back cross-site, so these cookies must be
 * `SameSite=None`, which requires `Secure`. Over local http they are `Lax`,
 * which works because the stub is same-site.
 */
export const ENTRA_ID_SIGN_IN_COOKIE = 'entra-id-sign-in'
export const RETURN_TO_COOKIE = 'entra-id-return-to'

const ONE_HOUR_IN_MILLISECONDS = 3600000

/** @type {Configuration} */
let oidcClient

/**
 * @param {Server} server
 */
export const registerEntraIdSignIn = async (server) => {
  const discoveryUri = config.get('entraId.oidcWellKnownConfigurationUrl')

  oidcClient = await createOidcConfig({
    discoveryUri,
    clientId: config.get('entraId.clientId'),
    authProvider: {
      type: 'client_secret',
      getCredentials: async () => config.get('entraId.clientSecret')
    },
    // The Entra ID stub serves plain HTTP locally and in journey tests
    discoveryRequestOptions: discoveryUri.startsWith('http:')
      ? { execute: [allowInsecureRequests] } // NOSONAR: javascript:S1874 - deprecated to warn off production use; stub only
      : {}
  })

  const isSecure = config.get('isProduction')

  const cookieOptions = {
    password: config.get('session.cookie.password'),
    encoding: /** @type {const} */ ('iron'),
    path: '/',
    isSecure,
    isHttpOnly: true,
    isSameSite: /** @type {'None' | 'Lax'} */ (isSecure ? 'None' : 'Lax'),
    ignoreErrors: true,
    clearInvalid: true
  }

  server.state(ENTRA_ID_SIGN_IN_COOKIE, cookieOptions)
  server.state(RETURN_TO_COOKIE, {
    ...cookieOptions,
    ttl: ONE_HOUR_IN_MILLISECONDS
  })
}

/**
 * Sends the user to Entra ID, always asking which account to use.
 * @param {HapiRequest} request
 * @param {ResponseToolkit} h
 * @returns {Promise<ResponseObject>}
 */
export const signIn = (request, h) =>
  preLogin({
    oidcConfig: oidcClient,
    opts: {
      cookie: ENTRA_ID_SIGN_IN_COOKIE,
      oidc: {
        externalBaseUrl: config.get('appBaseUrl'),
        loginCallbackUri: CALLBACK_PATH,
        scope: getScopesForAuth().join(' '),
        responseMode: 'form_post',
        prompt: 'select_account'
      }
    },
    h,
    logger: request.logger
  })

/**
 * Exchanges the code Entra ID posted back for tokens.
 * @param {HapiRequest} request
 * @param {ResponseToolkit} h
 * @returns {Promise<EntraIdCredentials>}
 */
export const completeSignIn = async (request, h) => {
  /** @type {{ codeVerifier?: string, nonce?: string, state?: string }} */
  const { codeVerifier, nonce, state } =
    request.state[ENTRA_ID_SIGN_IN_COOKIE] ?? {}
  h.unstate(ENTRA_ID_SIGN_IN_COOKIE)

  const currentUrl = new URL(CALLBACK_PATH, config.get('appBaseUrl'))
  for (const [name, value] of Object.entries(request.payload ?? {})) {
    currentUrl.searchParams.set(name, String(value))
  }

  const { accessToken, refreshToken } = await postLogin({
    codeVerifier,
    nonce,
    state,
    oidcConfig: oidcClient,
    currentUrl,
    logger: request.logger
  })

  const tokenPayload = await verifyToken(accessToken)

  return {
    profile: {
      id: tokenPayload.oid,
      email: tokenPayload.preferred_username,
      displayName: tokenPayload.name?.trim() || '',
      loginHint: tokenPayload.login_hint
    },
    token: accessToken,
    refreshToken
  }
}

/**
 * Remembers the page the user signed in from, unless it is the callback.
 * @param {HapiRequest} request
 * @param {ResponseToolkit} h
 */
export const rememberReturnTo = (request, h) => {
  if (!request.info.referrer) {
    return
  }

  const { hash, pathname, search } = new URL(request.info.referrer)

  if (!pathname.startsWith(CALLBACK_PATH)) {
    h.state(RETURN_TO_COOKIE, `${pathname}${search}${hash}`)
  }
}

/**
 * @param {HapiRequest} request
 * @param {ResponseToolkit} h
 * @returns {string | undefined}
 */
export const takeReturnTo = (request, h) => {
  h.unstate(RETURN_TO_COOKIE)

  // Sealed with iron, so only `rememberReturnTo` can have written it
  return /** @type {string | undefined} */ (request.state[RETURN_TO_COOKIE])
}
