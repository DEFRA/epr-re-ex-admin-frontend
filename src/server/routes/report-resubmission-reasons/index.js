import { reportResubmissionReasonsGetController } from './controller.get.js'
import { reportResubmissionReasonsCsvController } from './controller.get-csv.js'
import {
  REPORT_SUBMISSION_PATHS,
  atReportAddress
} from '#server/common/helpers/report-address.js'

const PAGE_TITLE = 'Why a report requires resubmission'

export const reportResubmissionReasons = {
  plugin: {
    name: 'report-resubmission-reasons',
    register(server) {
      server.route(
        REPORT_SUBMISSION_PATHS.flatMap((base) => [
          {
            method: 'GET',
            path: `${base}/resubmission-reasons`,
            ...reportResubmissionReasonsGetController,
            options: {
              pre: [atReportAddress('/resubmission-reasons')],
              app: { pageTitle: PAGE_TITLE }
            }
          },
          {
            method: 'GET',
            path: `${base}/resubmission-reasons/csv`,
            ...reportResubmissionReasonsCsvController,
            options: {
              pre: [atReportAddress('/resubmission-reasons/csv')]
            }
          }
        ])
      )
    }
  }
}
