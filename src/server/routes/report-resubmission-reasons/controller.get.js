import { reportStatus } from '#server/common/constants/report-status.js'
import { fetchJsonFromBackend } from '#server/common/helpers/fetch-json-from-backend.js'
import { fetchReportingPeriods } from '#server/common/helpers/fetch-reporting-periods.js'
import {
  fetchOrganisationView,
  registrationIn
} from '#server/common/helpers/fetch-organisation-view.js'
import { formatPeriod } from '#server/common/helpers/format-reporting-period.js'
import { formatDateTime } from '#server/common/helpers/formatters.js'
import { periodSubmissionResubmissionReasonsPath } from '#server/common/helpers/backend-paths.js'
import {
  registrationYearBreadcrumbs,
  reportResubmissionReasonsUrl
} from '#server/common/helpers/page-urls.js'
import { toReasonsView } from './to-reasons-view.js'

/**
 * @import { PeriodSubmissionRequest } from '#server/common/hapi-types.js'
 * @import { ResubmissionReasons } from './to-reasons-view.js'
 */

/**
 * @param {PeriodSubmissionRequest} request
 * @returns {Promise<ResubmissionReasons>}
 */
export const fetchResubmissionReasons = (request) =>
  fetchJsonFromBackend(
    request,
    periodSubmissionResubmissionReasonsPath(request.params),
    {}
  )

/**
 * When the submission was resubmitted: the submitted date of the period's next
 * submitted submission, or null while it still requires resubmission.
 * @param {PeriodSubmissionRequest} request
 * @returns {Promise<string | null>}
 */
const fetchResubmittedAt = async (request) => {
  const { year, cadence, period, submissionNumber } = request.params
  const reportingPeriods = await fetchReportingPeriods(request, {
    ...request.params,
    year: Number(year)
  })
  const [resubmission] = reportingPeriods
    .filter(
      (item) =>
        item.cadence === cadence &&
        item.period === Number(period) &&
        item.submissionNumber > Number(submissionNumber) &&
        item.report?.status === reportStatus.submitted
    )
    .sort((a, b) => a.submissionNumber - b.submissionNumber)
  return resubmission ? resubmission.report.submittedAt : null
}

/**
 * @param {PeriodSubmissionRequest['params']} params
 * @param {string | null} resubmittedAt
 */
const toHeading = (
  { year, cadence, period, submissionNumber },
  resubmittedAt
) =>
  resubmittedAt
    ? `Why report for ${formatPeriod(period, cadence)} ${year} submission ${submissionNumber} required resubmission`
    : `Why ${formatPeriod(period, cadence)} ${year} requires resubmission`

export const reportResubmissionReasonsGetController = {
  /** @param {PeriodSubmissionRequest} request */
  async handler(request, h) {
    const { organisationNumber, registrationNumber, year, cadence } =
      request.params

    const [organisation, reasons, resubmittedAt] = await Promise.all([
      fetchOrganisationView(request, organisationNumber),
      fetchResubmissionReasons(request),
      fetchResubmittedAt(request)
    ])
    const registration = registrationIn(organisation, registrationNumber)
    const view = toReasonsView(request.params, reasons)

    return h.view('routes/report-resubmission-reasons/index', {
      pageTitle: request.route.settings.app?.pageTitle,
      heading: toHeading(request.params, resubmittedAt),
      resubmittedAt: resubmittedAt && formatDateTime(resubmittedAt),
      comparedWithLabel: resubmittedAt
        ? 'Summary log it was flagged on'
        : 'Latest submitted summary log',
      breadcrumbs: registrationYearBreadcrumbs(request.params),
      holder: {
        organisationName: organisation.name,
        registrationNumber,
        // Monthly reports are the accredited ones.
        accreditationNumber:
          cadence === 'monthly'
            ? registration.accreditations[year]?.accreditationNumber
            : null
      },
      csvUrl: view.changes.sections?.length
        ? `${reportResubmissionReasonsUrl(request.params)}/csv`
        : null,
      ...view
    })
  }
}
