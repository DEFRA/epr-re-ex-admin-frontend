import { formatDateTime } from '#server/common/helpers/formatters.js'
import { summaryLogUrl } from '#server/common/helpers/page-urls.js'
import { COLUMN_HEADERS } from './column-headers.js'
import { REPORT_FIELD_LABELS } from './report-field-labels.js'

/**
 * @typedef {{ organisationNumber: string, registrationNumber: string }} RegistrationKeys
 * @typedef {{ summaryLogId: string | null, submittedAt?: string | null }} SummaryLogRef
 * @typedef {{ field: string, before: unknown, after: unknown }} FieldChange
 * @typedef {{ rowId: string, change: string, fields: FieldChange[] }} RowChange
 * @typedef {{
 *   flaggedBecause: {
 *     closedPeriodRestated?: { uploadedAt: string, summaryLog: SummaryLogRef },
 *     operatorRequested?: { requestedAt: string, requestedBy: { name?: string, email?: string } }
 *   },
 *   resubmittedAt: string | null,
 *   changesSinceSubmission:
 *     | { cannotCompare: string, reportSource: SummaryLogRef | null, latest: SummaryLogRef | null }
 *     | {
 *         reportSource: SummaryLogRef,
 *         latest: SummaryLogRef,
 *         changedFields: string[],
 *         sections?: Record<string, RowChange[]>
 *       }
 * }} ResubmissionReasons
 */

const SECTION_TITLES = {
  wasteReceived: 'Waste received',
  wasteExported: 'Waste exported',
  wasteRepatriated: 'Repatriated',
  wasteSentOn: 'Sent on'
}

const CHANGE_LABELS = {
  added: 'Added',
  removed: 'Removed',
  movedIn: 'Moved in',
  movedOut: 'Moved out',
  changed: 'Changed'
}

/**
 * @param {unknown} value
 * @returns {string}
 */
const displayValue = (value) => {
  if (value === null || value === undefined) {
    return ''
  }
  return typeof value === 'string' ? value : JSON.stringify(value)
}

/**
 * @param {RegistrationKeys} keys
 * @param {string | null} summaryLogId
 */
const toSummaryLogUrl = (keys, summaryLogId) =>
  summaryLogId ? summaryLogUrl({ ...keys, summaryLogId }) : null

/**
 * @param {RegistrationKeys} keys
 * @param {SummaryLogRef | null} ref
 */
const toSummaryLogLink = (keys, ref) =>
  ref && {
    date: ref.submittedAt ? formatDateTime(ref.submittedAt) : '',
    url: toSummaryLogUrl(keys, ref.summaryLogId)
  }

/**
 * One entry per changed field of a section's rows.
 * @param {string} title
 * @param {RowChange[]} rows
 */
const toFieldRows = (title, rows) =>
  rows.flatMap(({ rowId, change, fields }) =>
    fields.map(({ field, before, after }) => ({
      section: title,
      rowId,
      change: CHANGE_LABELS[change],
      fieldLabel: COLUMN_HEADERS[field] ?? field,
      fieldName: field,
      before: displayValue(before),
      after: displayValue(after)
    }))
  )

/**
 * The sections the backend returned, in report order.
 * @param {Record<string, RowChange[]>} [sections]
 */
const toSections = (sections = {}) =>
  Object.entries(SECTION_TITLES)
    .filter(([key]) => sections[key])
    .map(([key, title]) => ({
      title,
      rows: toFieldRows(title, sections[key])
    }))

/**
 * @param {RegistrationKeys} keys
 * @param {ResubmissionReasons['flaggedBecause']} flaggedBecause
 */
const toFlaggedBecause = (
  keys,
  { closedPeriodRestated, operatorRequested }
) => ({
  upload: closedPeriodRestated && {
    uploadedAt: formatDateTime(closedPeriodRestated.uploadedAt),
    summaryLogUrl: toSummaryLogUrl(
      keys,
      closedPeriodRestated.summaryLog.summaryLogId
    )
  },
  request: operatorRequested && {
    requestedBy:
      operatorRequested.requestedBy.name ?? operatorRequested.requestedBy.email,
    requestedAt: formatDateTime(operatorRequested.requestedAt)
  }
})

/**
 * @param {RegistrationKeys} keys
 * @param {ResubmissionReasons['changesSinceSubmission']} changes
 */
const toChanges = (keys, changes) => {
  if ('cannotCompare' in changes) {
    return {
      cannotCompare: changes.cannotCompare,
      reportSource: toSummaryLogLink(keys, changes.reportSource),
      latest: toSummaryLogLink(keys, changes.latest)
    }
  }

  const sections = toSections(changes.sections)
  const changedFields = changes.changedFields.map(
    (path) => REPORT_FIELD_LABELS[path] ?? path
  )

  return {
    cannotCompare: null,
    reportSource: toSummaryLogLink(keys, changes.reportSource),
    latest: toSummaryLogLink(keys, changes.latest),
    changedFields,
    sections,
    hasNoChanges: changedFields.length === 0 && sections.length === 0
  }
}

/**
 * The view model of the reasons page.
 * @param {RegistrationKeys} keys
 * @param {ResubmissionReasons} reasons
 */
export const toReasonsView = (keys, reasons) => ({
  flaggedBecause: toFlaggedBecause(keys, reasons.flaggedBecause),
  changes: toChanges(keys, reasons.changesSinceSubmission)
})
