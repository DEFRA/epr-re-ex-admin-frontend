import { orsUploadGetController } from './controller.get.js'
import { orsDownloadController } from './controller.download.js'
import { orsListGetController } from './controller.list.get.js'
import { orsMatchesGetController } from './controller.matches.get.js'
import { orsIdChangesGetController } from './controller.ors-id-changes.js'
import {
  orsDecideClearDecisionPostController,
  orsDecideClearFlagPostController,
  orsDecideFlagPostController,
  orsDecideQueueGetController,
  orsDecideSiteGetController,
  orsDecideSitePostController
} from './controller.decide.js'
import { orsUploadStatusGetController } from './controller.status.get.js'
import { registrationServiceDownloadController } from './controller.registration-service-download.js'
import { orsUploadRoutes } from './constants.js'
import { requireScope } from '#server/common/helpers/auth/require-scope.js'
import { SCOPES } from '#server/common/helpers/auth/scopes.js'
import Joi from 'joi'

const requireWrite = [requireScope(SCOPES.adminWrite)]

const requireMatchDecisions = [
  requireScope(SCOPES.adminOverseasSiteMatchDecisions)
]

const decidePage = { pageTitle: 'Decide overseas site matches' }

const matchesPage = {
  pageTitle: 'Overseas reprocessing sites matched with the registration service'
}

const decideSiteParams = Joi.object({
  registrationNumber: Joi.string().required(),
  orsId: Joi.string().required()
})

/** A button on a site's decide page that sends nothing but the crumb. */
const siteActionOptions = {
  pre: requireMatchDecisions,
  app: decidePage,
  validate: {
    params: decideSiteParams,
    payload: Joi.object({ crumb: Joi.string() })
  }
}

/** The pages where a person decides which registration service site each 2026 site is. */
const decideRoutes = [
  {
    method: 'GET',
    path: orsUploadRoutes.decide,
    ...orsDecideQueueGetController,
    options: { pre: requireMatchDecisions, app: decidePage }
  },
  {
    method: 'GET',
    path: orsUploadRoutes.decideSite,
    ...orsDecideSiteGetController,
    options: {
      pre: requireMatchDecisions,
      app: decidePage,
      validate: { params: decideSiteParams }
    }
  },
  {
    method: 'POST',
    path: orsUploadRoutes.decideSite,
    ...orsDecideSitePostController,
    options: {
      pre: requireMatchDecisions,
      app: decidePage,
      validate: {
        params: decideSiteParams,
        payload: Joi.object({
          crumb: Joi.string(),
          choice: Joi.string().required(),
          reason: Joi.string().trim().allow('').default('')
        })
      }
    }
  },
  {
    method: 'POST',
    path: orsUploadRoutes.decideSiteFlag,
    ...orsDecideFlagPostController,
    options: {
      pre: requireMatchDecisions,
      app: decidePage,
      validate: {
        params: decideSiteParams,
        payload: Joi.object({
          crumb: Joi.string(),
          note: Joi.string().trim().allow('').default('')
        })
      }
    }
  },
  {
    method: 'POST',
    path: orsUploadRoutes.decideSiteClearFlag,
    ...orsDecideClearFlagPostController,
    options: siteActionOptions
  },
  {
    method: 'POST',
    path: orsUploadRoutes.decideSiteClearDecision,
    ...orsDecideClearDecisionPostController,
    options: siteActionOptions
  }
]

export const orsUpload = {
  plugin: {
    name: 'ors-upload',
    register(server) {
      server.route([
        {
          method: 'GET',
          path: orsUploadRoutes.list,
          ...orsListGetController,
          options: {
            app: { pageTitle: 'Overseas reprocessing sites' }
          }
        },
        {
          method: 'POST',
          path: orsUploadRoutes.list,
          ...orsDownloadController
        },
        {
          method: 'GET',
          path: orsUploadRoutes.uploads,
          ...orsUploadGetController,
          options: {
            pre: requireWrite,
            app: { pageTitle: 'Upload ORS workbooks' }
          }
        },
        {
          method: 'GET',
          path: orsUploadRoutes.uploadStatus,
          ...orsUploadStatusGetController,
          options: {
            app: { pageTitle: 'ORS upload status' },
            validate: {
              params: Joi.object({
                importId: Joi.string().uuid().required()
              })
            }
          }
        },
        {
          method: 'POST',
          path: orsUploadRoutes.registrationServiceDownload,
          ...registrationServiceDownloadController
        },
        {
          method: 'GET',
          path: orsUploadRoutes.matches,
          ...orsMatchesGetController,
          options: { pre: requireMatchDecisions, app: matchesPage }
        },
        {
          method: 'GET',
          path: orsUploadRoutes.orsIdChanges,
          ...orsIdChangesGetController,
          options: { pre: requireMatchDecisions, app: matchesPage }
        },
        ...decideRoutes
      ])
    }
  }
}
