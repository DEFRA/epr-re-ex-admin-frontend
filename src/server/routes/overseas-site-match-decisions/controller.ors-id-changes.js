import { createLogger } from '#server/common/helpers/logging/logger.js'
import { reportUrlForYear } from '#server/common/helpers/report-year.js'
import { overseasSiteMatchRoutes } from './constants.js'
import {
  OperatorNotFoundError,
  withOperatorNames
} from './ors-id-change-operators.js'
import { orsIdChangeList, orsIdChangesCsv } from './ors-id-changes.js'
import { csvAttachment } from '#server/routes/ors-upload/overseas-sites-csv.js'
import { yearOfDecidedSites } from './site-match-decisions.js'
import { fetchSitesToMatch, readFailureMessage } from './sites-to-match.js'

/**
 * @import { ResponseToolkit } from '@hapi/hapi'
 * @import { HapiRequest } from '#server/common/hapi-types.js'
 */

const logger = createLogger()

/**
 * When the list was taken, in a form a filename can hold.
 *
 * @param {Date} takenAt
 */
const filenameTimeOf = (takenAt) =>
  takenAt
    .toISOString()
    .replace(/\.\d+Z$/, 'Z')
    .replaceAll(':', '-')

export const orsIdChangesGetController = {
  /**
   * Downloads the list of ORS ID changes as the matching stands now. While
   * the list cannot be produced, the matching page says why.
   *
   * @param {HapiRequest} request
   * @param {ResponseToolkit} h
   */
  async handler(request, h) {
    try {
      const list = orsIdChangeList(
        await fetchSitesToMatch(request, yearOfDecidedSites)
      )
      if (!list.ready) {
        return h.redirect(
          reportUrlForYear(overseasSiteMatchRoutes.matches, yearOfDecidedSites)
        )
      }

      return csvAttachment(
        h,
        await orsIdChangesCsv(await withOperatorNames(request, list.changes)),
        `ors-id-changes-${filenameTimeOf(new Date())}.csv`
      )
    } catch (error) {
      logger.error({
        err: error,
        message: 'Failed to produce the list of ORS ID changes'
      })

      return h.view('routes/overseas-site-match-decisions/matches', {
        pageTitle: request.route.settings.app?.pageTitle,
        error:
          error instanceof OperatorNotFoundError
            ? error.message
            : readFailureMessage(error)
      })
    }
  }
}
