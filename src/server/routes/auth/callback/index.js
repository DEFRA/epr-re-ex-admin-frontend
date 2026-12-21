import {
  completeSignIn,
  takeReturnTo
} from '#server/common/helpers/auth/entra-id-sign-in.js'
import { createUserSession } from '#server/common/helpers/auth/create-user-session.js'
import { fetchAdminMe } from '#server/common/helpers/auth/fetch-admin-me.js'
import { randomUUID } from 'node:crypto'
import { statusCodes } from '#server/common/constants/status-codes.js'
import { auditSignIn } from '#server/common/helpers/auditing/index.js'
import { loggingEventActions } from '#server/common/enums/event.js'
import { metrics } from '#server/common/helpers/metrics/index.js'

/**
 * @import { ResponseToolkit } from '@hapi/hapi'
 * @import { HapiRequest, UserSession } from '#server/common/hapi-types.js'
 */

export default {
  method: 'POST',
  path: '/auth/callback',
  options: {
    auth: false,
    // Entra ID posts here cross-site, so it carries no CSRF token
    plugins: { crumb: false },
    payload: { allow: 'application/x-www-form-urlencoded' }
  },
  /**
   * @param {HapiRequest} request
   * @param {ResponseToolkit} h
   */
  handler: async function (request, h) {
    const returnTo = takeReturnTo(request, h)

    let credentials
    try {
      credentials = await completeSignIn(request, h)
    } catch (error) {
      request.logger.error({ err: error, message: 'Sign-in failed' })
      await metrics.signIn.failure()
      return h.view('unauthorised')
    }

    const { profile, token, refreshToken } = credentials

    const { displayName, id: userId, email, loginHint } = profile

    let scopes = []
    try {
      const adminMe = await fetchAdminMe(token)
      scopes = adminMe.scopes
    } catch (error) {
      const statusCode = /** @type {{ statusCode?: number }} */ (error)
        .statusCode
      if (statusCode === statusCodes.forbidden) {
        request.logger.info({
          message: `Sign-in denied: user ${email} has no admin tier`,
          event: { action: loggingEventActions.signIn, reason: 'no_admin_tier' }
        })
        await metrics.signIn.failure()
        return h.view('unauthorised')
      }
      request.logger.error({
        err: error,
        message: 'Failed to resolve admin scopes from backend'
      })
      await metrics.signIn.failure()
      throw error
    }

    const sessionId = randomUUID()

    /** @type {UserSession} */
    const userSession = {
      sessionId,
      userId,
      displayName,
      email,
      loginHint,
      isAuthenticated: true,
      scopes,
      token,
      refreshToken
    }
    await createUserSession(request, userSession)

    const safeRedirect = getSafeRedirect(returnTo ?? '/')

    request.logger.info({
      message: 'User signed in',
      event: {
        action: loggingEventActions.signIn,
        reason: `userId=${userId} displayName=${displayName}`
      }
    })
    auditSignIn(userSession)
    await metrics.signIn.success()

    request.logger.info({
      message: `Sign-in complete, redirecting user to ${safeRedirect}`
    })
    return h.redirect(safeRedirect)
  }
}

function getSafeRedirect(redirect) {
  return !redirect.startsWith('/') || redirect.startsWith('//') ? '/' : redirect
}
