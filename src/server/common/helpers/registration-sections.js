import Boom from '@hapi/boom'
import { fetchJsonFromBackend } from '#server/common/helpers/fetch-json-from-backend.js'
import {
  accreditationPath,
  registrationPath
} from '#server/common/helpers/backend-paths.js'
import { fetchReportingPeriods } from '#server/common/helpers/fetch-reporting-periods.js'
import { toReportingPeriods } from '#server/common/helpers/reporting-periods.js'
import { statusCodes } from '#server/common/constants/status-codes.js'
import {
  overseasSitesUrl,
  prnActivityDownloadUrl,
  reportResubmissionReasonsUrl,
  reportSubmissionUrl,
  reportUnsubmitUrl,
  summaryLogUrl,
  wasteBalanceEventsUrl,
  wasteRecordsDownloadUrl
} from '#server/common/helpers/page-urls.js'
import {
  periodStatus,
  reportStatus
} from '#server/common/constants/report-status.js'
import { SCOPES } from '#server/common/helpers/auth/scopes.js'
import { fetchWasteRecordYears } from '#server/common/helpers/fetch-waste-record-years.js'
import { formatDateTime } from '#server/common/helpers/formatters.js'

/**
 * The sections the registration overview and a registration's year pages
 * share: summary logs, reports, waste balance and the registration's links.
 *
 * @import { PeriodStatus } from '#server/common/constants/report-status.js'
 * @import { HapiRequest } from '#server/common/hapi-types.js'
 * @import { PeriodSubmissionParams } from '#server/common/helpers/backend-paths.js'
 * @import { RegistrationView } from '#server/common/helpers/fetch-organisation-view.js'
 * @import { AccreditationKeys, RegistrationKeys } from '#server/common/helpers/natural-keys/swap-keys.js'
 */

const GREEN_TAG = 'govuk-tag--green'
const RED_TAG = 'govuk-tag--red'

/**
 * Labels for every periodStatus value, matching the wording the operator sees
 * in epr-frontend. Typed exhaustively so a status added to the enum cannot ship
 * without a label; a status the backend adds before this mirror knows about it
 * still renders as its raw token rather than blank.
 * @type {Record<PeriodStatus, string>}
 */
const PERIOD_STATUS_LABELS = {
  [periodStatus.due]: 'Due',
  [periodStatus.inProgress]: 'In progress',
  [periodStatus.overdue]: 'Overdue',
  [periodStatus.readyToSubmit]: 'Ready to submit',
  [periodStatus.requiresResubmission]: 'Requires resubmission',
  [periodStatus.submitted]: 'Submitted'
}

/**
 * Builds the view model for a reports table row, leaving the markup to the
 * template. The Unsubmit action is offered only where the backend would accept
 * it - a submitted report that is neither superseded nor flagged for
 * resubmission. Hiding it is UX; the backend enforces both rules and the
 * admin.write scope. View reasons is offered on a period that requires
 * resubmission, pointing at its latest submitted report (the flagged one).
 * @param {{ organisationNumber: string, registrationNumber: string }} keys
 * @param {boolean} hasAdminWrite
 */
const toReportRow = (keys, hasAdminWrite) => (period) => {
  const submission = {
    ...keys,
    year: String(period.year),
    cadence: period.cadence,
    period: String(period.period),
    submissionNumber: String(period.submissionNumber)
  }

  const canUnsubmit =
    hasAdminWrite &&
    period.report?.status === reportStatus.submitted &&
    !period.isSuperseded &&
    !period.isFlaggedForResubmission

  // A resubmission draft keeps the period in its requires-resubmission state
  // rather than reporting the draft's own status, matching what the operator
  // sees in epr-frontend. Otherwise the framing vanishes the moment the draft
  // is started, leaving no sign why the submitted row lost its Unsubmit link.
  const status =
    period.periodStatus === periodStatus.requiresResubmission
      ? period.periodStatus
      : (period.report?.status ?? period.periodStatus)

  return {
    formattedPeriod: period.formattedPeriod,
    submissionNumber: period.report ? period.submissionNumber : '',
    dueDate: period.dueDate,
    submittedAt: toSubmittedAt(period.report),
    statusText: PERIOD_STATUS_LABELS[status] ?? status,
    viewUrl: period.report ? reportSubmissionUrl(submission) : null,
    unsubmitUrl: canUnsubmit
      ? `${reportUnsubmitUrl(submission)}/confirm`
      : null,
    reasonsUrl: toReasonsUrl(
      status,
      submission,
      period.latestSubmittedSubmissionNumber
    ),
    earlierReasonsUrl: toEarlierReasonsUrl(period.isSuperseded, submission)
  }
}

/**
 * @param {{ status: string, submittedAt?: string | null } | null} report
 */
const toSubmittedAt = (report) =>
  report?.status === reportStatus.submitted
    ? formatDateTime(/** @type {string} */ (report.submittedAt))
    : ''

/**
 * Why an earlier submission, superseded by its resubmission, required it.
 * @param {boolean} isSuperseded
 * @param {PeriodSubmissionParams} submission
 */
const toEarlierReasonsUrl = (isSuperseded, submission) =>
  isSuperseded ? reportResubmissionReasonsUrl(submission) : null

/**
 * The flagged report's reasons page, for a period requiring resubmission. Such
 * a period always has a flagged submitted report, so its latest submitted
 * submission exists.
 * @param {string} status
 * @param {PeriodSubmissionParams} submission
 * @param {number | undefined} latestSubmittedSubmissionNumber
 */
const toReasonsUrl = (status, submission, latestSubmittedSubmissionNumber) =>
  status === periodStatus.requiresResubmission
    ? reportResubmissionReasonsUrl({
        ...submission,
        submissionNumber: String(latestSubmittedSubmissionNumber)
      })
    : null

const STATUS_DISPLAY = {
  submitted: { label: 'Success', className: GREEN_TAG },
  rejected: { label: 'Failed (Rejected)', className: RED_TAG },
  invalid: { label: 'Failed (Invalid)', className: RED_TAG },
  validation_failed: { label: 'Failed (Validation)', className: RED_TAG },
  submission_failed: { label: 'Failed (Submission)', className: RED_TAG }
}

/**
 * Builds the view model for a summary log row. STATUS_DISPLAY keeps the
 * status-to-label-and-colour decision; the template renders it through the
 * govukTag macro so the tag markup has a single source.
 * @param {RegistrationKeys} registrationKeys
 */
const toSummaryLogRow = (registrationKeys) => (summaryLog) => {
  const { summaryLogId, uploadedAt, status } = summaryLog
  const { label, className } = STATUS_DISPLAY[status]
  const viewUrl = summaryLogUrl({ ...registrationKeys, summaryLogId })

  return {
    uploadedAt,
    label,
    className,
    viewUrl,
    downloadUrl: `${viewUrl}/file`
  }
}

/**
 * @param {HapiRequest} request
 * @param {AccreditationKeys} accreditationKeys
 */
export const fetchWasteBalance = async (request, accreditationKeys) => {
  try {
    return await fetchJsonFromBackend(
      request,
      `${accreditationPath(accreditationKeys)}/waste-balance`,
      {}
    )
  } catch (err) {
    // A 404 is an accreditation the backend does not serve, not an outage
    if (!Boom.isBoom(err, statusCodes.notFound)) {
      request.logger.warn({ message: 'Failed to fetch waste balance', err })
    }
    return null
  }
}

/**
 * The years waste records are available for, or none where they could not be
 * read, so the page shows no download rather than failing.
 * @param {HapiRequest} request
 * @returns {Promise<string[]>}
 */
export const fetchWasteRecordYearsOrNone = async (request) => {
  try {
    return await fetchWasteRecordYears(request)
  } catch (err) {
    request.logger.warn({ message: 'Failed to fetch waste record years', err })
    return []
  }
}

/**
 * The registration's summary logs for `year`.
 * @param {HapiRequest} request
 * @param {RegistrationKeys} registrationKeys
 * @param {string} year
 */
export const fetchSummaryLogRows = async (request, registrationKeys, year) => {
  const { summaryLogs } = await fetchJsonFromBackend(
    request,
    `${registrationPath(registrationKeys)}/summary-logs?year=${encodeURIComponent(year)}`,
    {}
  )
  return summaryLogs.map(toSummaryLogRow(registrationKeys))
}

/**
 * The registration's reporting periods for `year`, or `null` when the backend
 * does not serve the registration, as with one missing data the read model
 * needs.
 * @param {HapiRequest} request
 * @param {RegistrationKeys} registrationKeys
 * @param {number} year
 */
export const fetchPeriods = async (request, registrationKeys, year) => {
  try {
    return await fetchReportingPeriods(request, { ...registrationKeys, year })
  } catch (err) {
    if (Boom.isBoom(err, statusCodes.notFound)) {
      return null
    }
    throw err
  }
}

/**
 * The reports table rows for the periods, with Unsubmit offered only to
 * admin.write.
 * @param {RegistrationKeys} registrationKeys
 * @param {object[] | null} reportingPeriods
 * @param {string[]} scopes - the user's
 */
export const toReportRows = (registrationKeys, reportingPeriods, scopes) =>
  reportingPeriods
    ? toReportingPeriods(reportingPeriods).map(
        toReportRow(registrationKeys, scopes.includes(SCOPES.adminWrite))
      )
    : []

/**
 * The links a year page derives from the registration; the
 * accreditation-scoped ones only when it has an accreditation, and the waste
 * records download only for a year waste records are available for.
 * @param {RegistrationView} registration
 * @param {AccreditationKeys} yearKeys - the page's registration and year
 * @param {AccreditationKeys | null} accreditationKeys
 * @param {string[]} wasteRecordYears
 */
export const toRegistrationLinks = (
  registration,
  yearKeys,
  accreditationKeys,
  wasteRecordYears
) => ({
  isExporter: registration.wasteProcessingType === 'exporter',
  ...(wasteRecordYears.includes(String(yearKeys.year)) && {
    wasteRecordsDownloadUrl: wasteRecordsDownloadUrl(yearKeys)
  }),
  ...(accreditationKeys && {
    wasteBalanceEventsUrl: wasteBalanceEventsUrl(accreditationKeys),
    overseasSitesUrl: overseasSitesUrl(accreditationKeys),
    prnActivityDownloadUrl: prnActivityDownloadUrl(accreditationKeys)
  })
})
