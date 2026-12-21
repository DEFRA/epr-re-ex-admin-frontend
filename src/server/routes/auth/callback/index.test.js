import { vi, beforeEach, describe, test, expect } from 'vitest'

import callbackRoute from './index.js'
import {
  completeSignIn,
  takeReturnTo
} from '#server/common/helpers/auth/entra-id-sign-in.js'
import { createUserSession } from '#server/common/helpers/auth/create-user-session.js'
import { fetchAdminMe } from '#server/common/helpers/auth/fetch-admin-me.js'
import { randomUUID } from 'node:crypto'
import { auditSignIn } from '#server/common/helpers/auditing/index.js'
import { metrics } from '#server/common/helpers/metrics/index.js'
import { asRequest, asToolkit } from '#server/common/test-helpers/fixtures.js'

vi.mock('#server/common/helpers/auth/entra-id-sign-in.js')
vi.mock('#server/common/helpers/auth/create-user-session.js')
vi.mock('#server/common/helpers/auth/fetch-admin-me.js')
vi.mock('#server/common/helpers/auditing/index.js')
vi.mock('node:crypto')

const ADMIN_ME_DEFAULT = {
  scopes: ['admin.read', 'admin.write', 'admin.dlq.purge']
}

describe('#callback route', () => {
  const mockToolkit = {
    view: vi.fn(),
    redirect: vi.fn()
  }

  const mockLogger = {
    info: vi.fn(),
    error: vi.fn()
  }

  const mockProfile = {
    displayName: 'John Doe',
    email: 'john.doe@example-user.test',
    id: 'user-id-123'
  }

  const mockToken = 'mock-jwt-token'
  const mockRefreshToken = 'mock-refresh-token'
  const mockSessionId =
    /** @type {`${string}-${string}-${string}-${string}-${string}`} */ (
      '00000000-0000-0000-0000-000000000456'
    )

  const mockRequest = { logger: mockLogger }

  const expectedUserSession = {
    userId: mockProfile.id,
    email: mockProfile.email,
    sessionId: mockSessionId,
    displayName: mockProfile.displayName,
    isAuthenticated: true,
    scopes: ADMIN_ME_DEFAULT.scopes,
    token: mockToken,
    refreshToken: mockRefreshToken
  }

  const handle = () =>
    callbackRoute.handler(asRequest(mockRequest), asToolkit(mockToolkit))

  beforeEach(() => {
    vi.resetAllMocks()
    vi.spyOn(metrics.signIn, 'success').mockResolvedValue()
    vi.spyOn(metrics.signIn, 'failure').mockResolvedValue()

    mockToolkit.view.mockReturnValue('unauthorised-view-result')
    mockToolkit.redirect.mockReturnValue('redirect-result')
    vi.mocked(completeSignIn).mockResolvedValue({
      profile: mockProfile,
      token: mockToken,
      refreshToken: mockRefreshToken
    })
    vi.mocked(takeReturnTo).mockReturnValue(undefined)
    vi.mocked(createUserSession).mockResolvedValue(undefined)
    vi.mocked(fetchAdminMe).mockResolvedValue(ADMIN_ME_DEFAULT)
    vi.mocked(randomUUID).mockReturnValue(mockSessionId)
  })

  test('Should accept the code Entra ID posts back', () => {
    expect(callbackRoute.method).toBe('POST')
    expect(callbackRoute.path).toBe('/auth/callback')
    expect(callbackRoute.options.plugins.crumb).toBe(false)
  })

  describe('When the sign in completes', () => {
    test.each([
      { returnTo: '/some-page', expectedRedirectUrl: '/some-page' },
      { returnTo: undefined, expectedRedirectUrl: '/' },
      { returnTo: '//protocol-relative-page', expectedRedirectUrl: '/' },
      { returnTo: 'http://some-other-domain', expectedRedirectUrl: '/' },
      { returnTo: 'non-relative-page', expectedRedirectUrl: '/' }
    ])(
      'Should create session and redirect to $expectedRedirectUrl when returning to $returnTo',
      async ({ returnTo, expectedRedirectUrl }) => {
        vi.mocked(takeReturnTo).mockReturnValue(returnTo)

        const result = await handle()

        expect(createUserSession).toHaveBeenCalledWith(
          mockRequest,
          expectedUserSession
        )
        expect(mockToolkit.redirect).toHaveBeenCalledWith(expectedRedirectUrl)
        expect(result).toBe('redirect-result')
      }
    )

    test('Should include loginHint in user session when present in profile', async () => {
      vi.mocked(completeSignIn).mockResolvedValue({
        profile: { ...mockProfile, loginHint: 'user@example.test' },
        token: mockToken,
        refreshToken: mockRefreshToken
      })

      await handle()

      expect(createUserSession).toHaveBeenCalledWith(mockRequest, {
        ...expectedUserSession,
        loginHint: 'user@example.test'
      })
    })

    test('Should resolve admin scopes with the access token', async () => {
      await handle()

      expect(fetchAdminMe).toHaveBeenCalledWith(mockToken)
    })

    test('Should log, audit and count the sign in', async () => {
      vi.mocked(takeReturnTo).mockReturnValue('/prn-activity')

      await handle()

      expect(mockLogger.info).toHaveBeenCalledWith({
        message: 'User signed in',
        event: {
          action: 'sign_in',
          reason: `userId=${mockProfile.id} displayName=${mockProfile.displayName}`
        }
      })
      expect(mockLogger.info).toHaveBeenCalledWith({
        message: 'Sign-in complete, redirecting user to /prn-activity'
      })
      expect(auditSignIn).toHaveBeenCalledWith(expectedUserSession)
      expect(metrics.signIn.success).toHaveBeenCalledTimes(1)
    })

    test('Should propagate a failure to create the session', async () => {
      vi.mocked(createUserSession).mockRejectedValue(
        new Error('Failed to create session')
      )

      await expect(handle()).rejects.toThrow('Failed to create session')
      expect(mockToolkit.redirect).not.toHaveBeenCalled()
    })
  })

  describe('When the sign in fails', () => {
    beforeEach(() => {
      vi.mocked(completeSignIn).mockRejectedValue(new Error('state mismatch'))
    })

    test('Should return unauthorised view without a session', async () => {
      const result = await handle()

      expect(mockToolkit.view).toHaveBeenCalledWith('unauthorised')
      expect(result).toBe('unauthorised-view-result')
      expect(createUserSession).not.toHaveBeenCalled()
      expect(auditSignIn).not.toHaveBeenCalled()
    })

    test('Should log why sign in failed and count the failure', async () => {
      await handle()

      expect(mockLogger.error).toHaveBeenCalledWith({
        err: new Error('state mismatch'),
        message: 'Sign-in failed'
      })
      expect(metrics.signIn.failure).toHaveBeenCalledTimes(1)
    })
  })

  describe('Admin role resolution', () => {
    test('Returns the unauthorised view when /v1/admin/me returns 403 (no admin tier)', async () => {
      vi.mocked(fetchAdminMe).mockRejectedValue(
        Object.assign(new Error('GET /v1/admin/me failed: 403 Forbidden'), {
          statusCode: 403
        })
      )

      const result = await handle()

      expect(mockToolkit.view).toHaveBeenCalledWith('unauthorised')
      expect(result).toBe('unauthorised-view-result')
      expect(createUserSession).not.toHaveBeenCalled()
    })

    test('Re-throws non-403 errors from /v1/admin/me so the platform sees the failure', async () => {
      vi.mocked(fetchAdminMe).mockRejectedValue(
        Object.assign(
          new Error('GET /v1/admin/me failed: 500 Internal Server Error'),
          { statusCode: 500 }
        )
      )

      await expect(handle()).rejects.toThrow('GET /v1/admin/me failed: 500')
      expect(createUserSession).not.toHaveBeenCalled()
    })
  })
})
