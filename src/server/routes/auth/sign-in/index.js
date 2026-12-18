import {
  rememberReturnTo,
  signIn
} from '#server/common/helpers/auth/entra-id-sign-in.js'
import { metrics } from '#server/common/helpers/metrics/index.js'

/**
 * @import { ResponseToolkit } from '@hapi/hapi'
 * @import { HapiRequest } from '#server/common/hapi-types.js'
 */

export default {
  method: 'GET',
  path: '/auth/sign-in',
  options: {
    auth: false
  },
  /**
   * @param {HapiRequest} request
   * @param {ResponseToolkit} h
   */
  handler: async (request, h) => {
    await metrics.signIn.attempted()
    rememberReturnTo(request, h)

    return signIn(request, h)
  }
}
