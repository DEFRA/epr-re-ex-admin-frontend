import Boom from '@hapi/boom'
import { config } from '#config/config.js'
import { errorCodes } from '#server/common/enums/error-codes.js'
import { statusCodes } from '../constants/status-codes.js'
import { classifierTail, internal } from './logging/cdp-boom.js'
import { getUserSession } from './auth/get-user-session.js'
import { withTraceId } from '@defra/hapi-tracing'
import { getTracingHeaderName } from './request-tracing.js'

/**
 * @import { HapiRequest } from '#server/common/hapi-types.js'
 */

/**
 * Whether the response's body is JSON, plain or JSON:API.
 *
 * @param {Response} response
 */
const carriesJson = (response) =>
  /^application\/(?:[\w.-]+\+)?json\b/.test(
    response.headers.get('content-type') ?? ''
  )

/**
 * Fetch JSON from a given path in the backend service.
 * @param {HapiRequest} request
 * @param {string} path
 * @param {RequestInit} [options]
 * @returns {Promise<*>}
 */
export const fetchJsonFromBackend = async (request, path, options) => {
  const eprBackendUrl = config.get('eprBackendUrl')
  const userSession = await getUserSession(request)

  const completeOptions = {
    ...options,
    headers: withTraceId(getTracingHeaderName(), {
      'Content-Type': 'application/json',
      ...options?.headers,
      Authorization: `Bearer ${userSession?.token}`
    })
  }

  const url = `${eprBackendUrl}${path}`

  try {
    const response = await fetch(url, completeOptions)

    if (!response.ok) {
      // Create a Boom error that matches the backend response
      const error = Boom.boomify(
        new Error(
          `Failed to fetch from backend at url: ${url}: ${response.status} ${response.statusText}`
        ),
        { statusCode: response.status }
      )

      if (carriesJson(response)) {
        error.output.payload = await response.json()
      }

      throw error
    }

    if (response.status === statusCodes.noContent) {
      return null
    }

    return await response.json()
  } catch (error) {
    // If it's already a Boom error, re-throw it
    if (error.isBoom) {
      throw error
    }

    throw internal(
      `Failed to fetch from backend at url: ${url}`,
      errorCodes.externalFetchFailed,
      {
        event: {
          action: 'external_fetch',
          reason: classifierTail(error)
        },
        cause: error
      }
    )
  }
}
