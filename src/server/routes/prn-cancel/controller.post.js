import { fetchJsonFromBackend } from '#server/common/helpers/fetch-json-from-backend.js'
import { statusCodes } from '#server/common/constants/status-codes.js'

const GENERIC_FAILURE_REASON =
  'There was a problem cancelling the PRN. Please try again.'

/**
 * Why the backend refused the cancel: the message of a plain refusal, or the
 * title of the first JSON:API error. A server error shows the generic reason.
 * @param {{ statusCode: number, payload?: { message?: string, errors?: { title?: string }[] } }} output
 * @returns {string}
 */
const refusalReasonOf = ({ statusCode, payload }) =>
  (statusCode < statusCodes.internalServerError &&
    (payload?.message ?? payload?.errors?.[0]?.title)) ||
  GENERIC_FAILURE_REASON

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

      const reason = refusalReasonOf(error.output)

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
