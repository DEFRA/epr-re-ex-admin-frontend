import { fetchJsonFromBackend } from '#server/common/helpers/fetch-json-from-backend.js'
import {
  fetchOrganisationView,
  registrationIn
} from '#server/common/helpers/fetch-organisation-view.js'
import { formatPeriod } from '#server/common/helpers/format-reporting-period.js'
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

export const reportResubmissionReasonsGetController = {
  /** @param {PeriodSubmissionRequest} request */
  async handler(request, h) {
    const { organisationNumber, registrationNumber, year, cadence, period } =
      request.params

    const [organisation, reasons] = await Promise.all([
      fetchOrganisationView(request, organisationNumber),
      fetchResubmissionReasons(request)
    ])
    const registration = registrationIn(organisation, registrationNumber)
    const view = toReasonsView(request.params, reasons)

    return h.view('routes/report-resubmission-reasons/index', {
      pageTitle: request.route.settings.app?.pageTitle,
      heading: `Why ${formatPeriod(period, cadence)} ${year} requires resubmission`,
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
