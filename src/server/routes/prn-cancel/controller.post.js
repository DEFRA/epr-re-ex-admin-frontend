import { fetchJsonFromBackend } from '#server/common/helpers/fetch-json-from-backend.js'
import { formatDate } from '#config/nunjucks/filters/format-date.js'
import { statusCodes } from '#server/common/constants/status-codes.js'

const GENERIC_FAILURE_REASON =
  'There was a problem cancelling the PRN. Please try again.'

const RELEVANT_YEAR_CLOSED = 'relevant-year-closed'

/**
 * @typedef {{
 *   code?: string,
 *   title?: string,
 *   detail?: string,
 *   meta?: { period?: { to?: string } }
 * }} JsonApiRefusal
 */

/**
 * The backend refuses a cancel once the note's issuing window has closed,
 * naming its last day; any other refusal explains itself in `detail`, or
 * its `title`.
 * @param {JsonApiRefusal} refusal
 * @param {string} accreditationYear
 * @returns {string | undefined}
 */
const jsonApiReasonOf = (refusal, accreditationYear) => {
  const lastDay = refusal.meta?.period?.to

  return refusal.code === RELEVANT_YEAR_CLOSED && lastDay
    ? `The ${accreditationYear} PRN issuing window closed on ${formatDate(lastDay, 'd MMMM yyyy')}, so its PRNs can no longer be cancelled.`
    : (refusal.detail ?? refusal.title)
}

/**
 * Why the backend refused the cancel. A server error shows the generic reason.
 * @param {{ statusCode: number, payload?: { message?: string, errors?: JsonApiRefusal[] } }} output
 * @param {string} accreditationYear
 * @returns {string}
 */
const refusalReasonOf = ({ statusCode, payload }, accreditationYear) => {
  if (statusCode >= statusCodes.internalServerError) {
    return GENERIC_FAILURE_REASON
  }
  const [refusal] = payload?.errors ?? []

  return (
    payload?.message ??
    (refusal && jsonApiReasonOf(refusal, accreditationYear)) ??
    GENERIC_FAILURE_REASON
  )
}

export const prnCancelPostController = {
  async handler(request, h) {
    const { prnId } = request.params
    const {
      prnNumber,
      organisationName,
      issuedTo,
      tonnage,
      material,
      accreditationNumber,
      accreditationYear
    } = request.payload

    const displayFields = {
      prnNumber,
      organisationName,
      issuedTo,
      tonnage,
      material,
      accreditationNumber,
      accreditationYear
    }

    try {
      await fetchJsonFromBackend(
        request,
        `/v1/admin/packaging-recycling-notes/${prnId}/cancel`,
        { method: 'POST' }
      )

      return h.view('routes/prn-cancel/result', {
        pageTitle: 'Cancel PRN',
        success: true,
        overviewUrl: '/prn-activity',
        ...displayFields
      })
    } catch (error) {
      request.logger.error({ err: error, message: 'Cancel PRN failed' })

      const reason = refusalReasonOf(error.output, accreditationYear)

      return h.view('routes/prn-cancel/result', {
        pageTitle: 'Cancel PRN',
        success: false,
        reason,
        overviewUrl: '/prn-activity',
        ...displayFields
      })
    }
  }
}
