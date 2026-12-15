import { orsMatchesGetController } from './controller.matches.get.js'
import { orsIdChangesGetController } from './controller.ors-id-changes.js'
import {
  orsDecideQueueGetController,
  orsDecideSiteGetController,
  orsDecideSitePostController
} from './controller.decide.js'
import {
  orsApplyListGetController,
  orsApplyRegistrationGetController,
  orsApplyRegistrationPostController,
  orsSendRegistrationAgainPostController
} from './controller.apply.js'
import { registrationServiceDownloadController } from './controller.registration-service-download.js'
import { overseasSiteMatchRoutes } from './constants.js'
import { requireScope } from '#server/common/helpers/auth/require-scope.js'
import { SCOPES } from '#server/common/helpers/auth/scopes.js'
import Joi from 'joi'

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

const applyPage = { pageTitle: 'Apply the ORS ID changes' }

const applyRegistrationParams = Joi.object({
  registrationNumber: Joi.string().required()
})

/** The pages where a person has the registration service apply the ORS ID changes, one registration at a time. */
const applyRoutes = [
  {
    method: 'GET',
    path: overseasSiteMatchRoutes.apply,
    ...orsApplyListGetController,
    options: {
      pre: requireMatchDecisions,
      app: applyPage,
      validate: { query: Joi.object({ applied: Joi.string() }) }
    }
  },
  {
    method: 'GET',
    path: overseasSiteMatchRoutes.applyRegistration,
    ...orsApplyRegistrationGetController,
    options: {
      pre: requireMatchDecisions,
      app: applyPage,
      validate: { params: applyRegistrationParams }
    }
  },
  {
    method: 'POST',
    path: overseasSiteMatchRoutes.applyRegistration,
    ...orsApplyRegistrationPostController,
    options: {
      pre: requireMatchDecisions,
      app: applyPage,
      validate: {
        params: applyRegistrationParams,
        payload: Joi.object({
          crumb: Joi.string(),
          previewed: Joi.string().required()
        })
      }
    }
  },
  {
    method: 'POST',
    path: overseasSiteMatchRoutes.sendRegistrationAgain,
    ...orsSendRegistrationAgainPostController,
    options: {
      pre: requireMatchDecisions,
      app: applyPage,
      validate: {
        params: applyRegistrationParams,
        payload: Joi.object({ crumb: Joi.string() })
      }
    }
  }
]

/** The pages where a person decides which registration service site each 2026 site is. */
const decideRoutes = [
  {
    method: 'GET',
    path: overseasSiteMatchRoutes.decide,
    ...orsDecideQueueGetController,
    options: { pre: requireMatchDecisions, app: decidePage }
  },
  {
    method: 'GET',
    path: overseasSiteMatchRoutes.decideSite,
    ...orsDecideSiteGetController,
    options: {
      pre: requireMatchDecisions,
      app: decidePage,
      validate: { params: decideSiteParams }
    }
  },
  {
    method: 'POST',
    path: overseasSiteMatchRoutes.decideSite,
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
  }
]

export const overseasSiteMatchDecisions = {
  plugin: {
    name: 'overseas-site-match-decisions',
    register(server) {
      server.route([
        {
          method: 'POST',
          path: overseasSiteMatchRoutes.registrationServiceDownload,
          ...registrationServiceDownloadController
        },
        {
          method: 'GET',
          path: overseasSiteMatchRoutes.matches,
          ...orsMatchesGetController,
          options: { pre: requireMatchDecisions, app: matchesPage }
        },
        {
          method: 'GET',
          path: overseasSiteMatchRoutes.orsIdChanges,
          ...orsIdChangesGetController,
          options: { pre: requireMatchDecisions, app: matchesPage }
        },
        ...decideRoutes,
        ...applyRoutes
      ])
    }
  }
}
