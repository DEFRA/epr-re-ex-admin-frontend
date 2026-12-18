import { registerEntraIdSignIn } from '#server/common/helpers/auth/entra-id-sign-in.js'
import { getCookieOptions } from '#server/common/helpers/auth/get-cookie-options.js'

export const authPlugin = {
  plugin: {
    name: 'auth-plugin',
    register: async (server) => {
      await registerEntraIdSignIn(server)
      server.auth.strategy('session', 'cookie', getCookieOptions())
      server.auth.default('session')
    }
  }
}
