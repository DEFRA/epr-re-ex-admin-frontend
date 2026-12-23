import { writeToString } from '@fast-csv/format'
import { sanitizeFormulaInjection } from '#server/common/helpers/sanitize-formula-injection.js'
import { fetchResubmissionReasons } from './controller.get.js'
import { toReasonsView } from './to-reasons-view.js'

/**
 * @import { PeriodSubmissionRequest } from '#server/common/hapi-types.js'
 */

// Excel reads a CSV as ANSI without this, garbling non-ASCII text.
const UTF8_BOM = '\uFEFF'

const HEADERS = ['Section', 'Row ID', 'Change', 'Field', 'Before', 'After']

export const reportResubmissionReasonsCsvController = {
  /** @param {PeriodSubmissionRequest} request */
  async handler(request, h) {
    const { year, cadence, period, submissionNumber } = request.params

    const { changes } = toReasonsView(
      request.params,
      await fetchResubmissionReasons(request)
    )

    const lines = (changes.sections ?? []).flatMap(({ rows }) =>
      rows.map((row) =>
        [
          row.section,
          row.rowId,
          row.change,
          row.fieldLabel,
          row.before,
          row.after
        ].map(sanitizeFormulaInjection)
      )
    )

    const csv = await writeToString([HEADERS, ...lines], { headers: false })

    return h
      .response(`${UTF8_BOM}${csv}`)
      .type('text/csv; charset=utf-8')
      .header(
        'Content-Disposition',
        `attachment; filename="resubmission-reasons-${year}-${cadence}-${period}-submission-${submissionNumber}.csv"`
      )
  }
}
