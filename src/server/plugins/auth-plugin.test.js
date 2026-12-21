import { vi, beforeEach, describe, test, expect } from 'vitest'

import { authPlugin } from './auth-plugin.js'
import { registerEntraIdSignIn } from '#server/common/helpers/auth/entra-id-sign-in.js'
import { getCookieOptions } from '#server/common/helpers/auth/get-cookie-options.js'
import { TEST_COOKIE_PASSWORD } from '#server/common/test-helpers/test-constants.js'

vi.mock('#server/common/helpers/auth/entra-id-sign-in.js')
vi.mock('#server/common/helpers/auth/get-cookie-options.js')

describe('#authPlugin', () => {
  const mockCookieOptions =
    /** @type {ReturnType<typeof getCookieOptions>} */ ({
      cookie: {
        password: TEST_COOKIE_PASSWORD,
        path: '/',
        isSecure: false,
        isSameSite: 'Lax'
      },
      redirectTo: false
    })

  const mockServer = {
    auth: {
      strategy: vi.fn(),
      default: vi.fn()
    }
  }

  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(registerEntraIdSignIn).mockResolvedValue()
    vi.mocked(getCookieOptions).mockReturnValue(mockCookieOptions)
  })

  test('Should register Entra ID sign in', async () => {
    await authPlugin.plugin.register(mockServer)

    expect(registerEntraIdSignIn).toHaveBeenCalledWith(mockServer)
  })

  test('Should make the session cookie the default auth strategy', async () => {
    await authPlugin.plugin.register(mockServer)

    expect(mockServer.auth.strategy).toHaveBeenCalledWith(
      'session',
      'cookie',
      mockCookieOptions
    )
    expect(mockServer.auth.default).toHaveBeenCalledWith('session')
  })

  test('Should fail to register when Entra ID cannot be discovered', async () => {
    vi.mocked(registerEntraIdSignIn).mockRejectedValue(
      new Error('Failed to discover Entra ID')
    )

    await expect(authPlugin.plugin.register(mockServer)).rejects.toThrow(
      'Failed to discover Entra ID'
    )
    expect(mockServer.auth.strategy).not.toHaveBeenCalled()
  })
})
