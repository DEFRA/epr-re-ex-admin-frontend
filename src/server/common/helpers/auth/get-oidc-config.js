import Wreck from '@hapi/wreck'
import { config } from '#config/config.js'

/**
 * @import { OidcConfig } from './types.js'
 */

const ONE_HOUR_MS = 60 * 60 * 1000

/** @type {OidcConfig | null} */
let cachedConfig = null
let cachedAt = 0
/** @type {Promise<OidcConfig> | null} */
let inflight = null

/**
 * @returns {Promise<OidcConfig>}
 */
async function getOidcConfig() {
  if (cachedConfig && Date.now() - cachedAt < ONE_HOUR_MS) {
    return cachedConfig
  }

  // Coalesce concurrent calls into a single fetch. The shared promise
  // means all awaiters receive the same resolved value (or rejection).
  // Clearing inflight in finally is safe — it's idempotent and by that
  // point the result is already cached (or the error already propagated).
  if (!inflight) {
    inflight = fetchOidcConfig()
  }

  try {
    return await inflight
  } finally {
    inflight = null
  }
}

/**
 * @returns {Promise<OidcConfig>}
 */
async function fetchOidcConfig() {
  const { payload } = await Wreck.get(
    config.get('entraId.oidcWellKnownConfigurationUrl'),
    {
      json: true
    }
  )

  const oidcConfig = /** @type {OidcConfig} */ (payload)

  cachedConfig = oidcConfig
  cachedAt = Date.now()

  return oidcConfig
}

export { getOidcConfig }
