/**
 * @import { PeriodSubmissionParams } from './helpers/backend-paths.js'
 * @import { Request, Server } from '@hapi/hapi'
 * @import { Yar } from '@hapi/yar'
 * @import { TypedLogger } from './helpers/logging/logger.js'
 */

/**
 * @typedef {{
 *   sessionId: string,
 *   userId: string,
 *   displayName: string,
 *   email: string,
 *   loginHint?: string,
 *   isAuthenticated: true,
 *   scopes: string[],
 *   token: string,
 *   refreshToken: string
 * }} UserSession
 */

/**
 * @typedef {Omit<Server, 'logger'> & {
 *   logger: TypedLogger
 * }} HapiServer
 */

/**
 * @typedef {Omit<Request, 'logger' | 'yar'> & {
 *   logger: TypedLogger,
 *   yar: Yar
 * }} HapiRequest
 */

/**
 * A request on one of the report routes, whose path pins a single submission of
 * a reporting period.
 * @typedef {HapiRequest & { params: PeriodSubmissionParams }} PeriodSubmissionRequest
 */

export {} // NOSONAR: javascript:S7787 - Required to make this file a module for JSDoc @import
