import { fetchJsonFromBackend } from '#server/common/helpers/fetch-json-from-backend.js'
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
 * Past tense for a submission that has since been resubmitted.
 * @param {PeriodSubmissionRequest} request
 * @param {string | null} resubmittedAt
 */
const toWording = (request, resubmittedAt) => {
  const { year, cadence, period, submissionNumber } = request.params
  const periodName = `${formatPeriod(period, cadence)} ${year}`
  return resubmittedAt
    ? {
        pageTitle: 'Why a report required resubmission',
        heading: `Why report for ${periodName} submission ${submissionNumber} required resubmission`,
        resubmittedAt: formatDateTime(resubmittedAt),
        comparedWithLabel: 'Latest summary log when it was flagged'
      }
    : {
        pageTitle: request.route.settings.app?.pageTitle,
        heading: `Why ${periodName} requires resubmission`,
        resubmittedAt: null,
        comparedWithLabel: 'Latest submitted summary log'
      }
}

export const reportResubmissionReasonsGetController = {
  /** @param {PeriodSubmissionRequest} request */
  async handler(request, h) {
    const { organisationNumber, registrationNumber, year, cadence } =
      request.params

    const [organisation, reasons] = await Promise.all([
      fetchOrganisationView(request, organisationNumber),
      fetchResubmissionReasons(request)
    ])
    const registration = registrationIn(organisation, registrationNumber)
    const view = toReasonsView(request.params, reasons)

    return h.view('routes/report-resubmission-reasons/index', {
      ...toWording(request, reasons.resubmittedAt),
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
