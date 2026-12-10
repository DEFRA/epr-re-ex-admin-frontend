import escapeHtml from 'lodash/escape.js'
import Boom from '@hapi/boom'

import { statusCodes } from '#server/common/constants/status-codes.js'
import { formatDateTime } from '#server/common/helpers/formatters.js'
import { createLogger } from '#server/common/helpers/logging/logger.js'
import { reportUrlForYear } from '#server/common/helpers/report-year.js'
import { orsUploadRoutes } from './constants.js'
import { orsIdChangeList } from './ors-id-changes.js'
import {
  applyCorrection,
  fetchCorrections,
  fingerprintOf,
  previewCorrection,
  registrationsToCorrect
} from './ors-id-corrections.js'
import { yearOfDecidedSites } from './site-match-decisions.js'
import { fetchSitesToMatch } from './sites-to-match.js'

/**
 * @import { ResponseObject, ResponseToolkit } from '@hapi/hapi'
 * @import { HapiRequest } from '#server/common/hapi-types.js'
 * @import { Correction, CorrectionPreview, RegistrationToCorrect } from './ors-id-corrections.js'
 */

/**
 * Each registration with changes still to apply, and each one applied.
 * @typedef {{ toCorrect: RegistrationToCorrect[], corrections: Correction[] }} Registrations
 */

/** @typedef {{ registrationNumber: string }} RegistrationParams */

/**
 * The form that applies a registration's changes, naming the changes the
 * person previewed by their fingerprint.
 * @typedef {{ previewed: string }} ApplyPayload
 */

const logger = createLogger()

const listView = 'routes/ors-upload/apply'

const registrationView = 'routes/ors-upload/apply-registration'

const readFailureMessage =
  'The ORS ID changes could not be read. Please try again.'

const previewFailureMessage =
  'The registration service could not say what the changes would do. Please try again.'

const changedSincePreviewMessage =
  'The changes have changed since you previewed them. Preview them again before applying them.'

const unknownOutcomeMessage =
  'Whether the ORS ID changes were applied is not known. Preview them again to find out before applying them again.'

/** @param {string} registrationNumber */
const registrationAddressOf = (registrationNumber) =>
  orsUploadRoutes.applyRegistration.replace(
    '{registrationNumber}',
    encodeURIComponent(registrationNumber)
  )

/**
 * The registrations, or null while the list of changes is not ready.
 *
 * @param {HapiRequest} request
 * @returns {Promise<Registrations | null>}
 */
const readRegistrations = async (request) => {
  const list = orsIdChangeList(
    await fetchSitesToMatch(request, yearOfDecidedSites)
  )
  if (!list.ready) {
    return null
  }
  return {
    toCorrect: registrationsToCorrect(list.changes),
    corrections: await fetchCorrections(request)
  }
}

const matchingUrl = reportUrlForYear(
  orsUploadRoutes.matches,
  yearOfDecidedSites
)

/** @param {ResponseToolkit} h */
const toMatching = (h) => h.redirect(matchingUrl)

/** @param {Correction} correction */
const appliedText = ({ correctedBy, correctedAt }) =>
  `Applied by ${correctedBy.name ?? correctedBy.email} on ${formatDateTime(correctedAt)}`

/**
 * The table's rows, by registration number. An applied registration shows
 * who applied it, whether or not it still has changes.
 *
 * @param {Registrations} registrations
 */
const registrationRows = ({ toCorrect, corrections }) => {
  const applied = new Map(
    corrections.map((correction) => [correction.registrationNumber, correction])
  )
  const pending = toCorrect.filter(
    ({ registrationNumber }) => !applied.has(registrationNumber)
  )
  return [
    ...pending.map(({ organisationNumber, registrationNumber, changes }) => ({
      registrationNumber,
      cells: [
        { text: registrationNumber },
        { text: organisationNumber },
        { text: String(changes.length) },
        { text: 'Not applied' },
        {
          html: `<a href="${escapeHtml(registrationAddressOf(registrationNumber))}" class="govuk-link">Preview<span class="govuk-visually-hidden"> registration ${escapeHtml(registrationNumber)}</span></a>`
        }
      ]
    })),
    ...corrections.map((correction) => ({
      registrationNumber: correction.registrationNumber,
      cells: [
        { text: correction.registrationNumber },
        { text: correction.organisationNumber },
        { text: String(correction.sites.length) },
        { text: appliedText(correction) },
        { text: '' }
      ]
    }))
  ]
    .sort((a, b) => a.registrationNumber.localeCompare(b.registrationNumber))
    .map(({ cells }) => cells)
}

/**
 * The registration's changes still to apply, or null when it has none or is
 * applied.
 *
 * @param {Registrations} registrations
 * @param {string} registrationNumber
 */
const toCorrectOf = ({ toCorrect, corrections }, registrationNumber) =>
  corrections.some(
    (correction) => correction.registrationNumber === registrationNumber
  )
    ? null
    : (toCorrect.find(
        (registration) => registration.registrationNumber === registrationNumber
      ) ?? null)

/**
 * An error in an error document from epr-backend. A refusal gives the
 * registration service's reason in its detail.
 * @typedef {{ code?: string, title: string, detail?: string }} BackendError
 */

/**
 * @param {unknown} error
 * @returns {error is BackendError}
 */
const isBackendError = (error) =>
  typeof error === 'object' &&
  error !== null &&
  'title' in error &&
  typeof error.title === 'string'

/**
 * The errors in an error document, or none where it holds none.
 *
 * @param {unknown} document
 * @returns {BackendError[]}
 */
const errorsIn = (document) =>
  typeof document === 'object' &&
  document !== null &&
  'errors' in document &&
  Array.isArray(document.errors)
    ? document.errors.filter(isBackendError)
    : []

/** @param {string} [reason] */
const refusalMessageOf = (reason) =>
  reason
    ? `The registration service refused the changes: ${reason}`
    : 'The registration service refused the changes.'

/**
 * The messages in epr-backend's refusal, each giving the registration
 * service's reason.
 *
 * @param {Boom.Boom} error
 */
const refusalMessagesOf = (error) => {
  const errors = errorsIn(error.output.payload)
  return errors.length
    ? errors.map(({ title, detail }) => refusalMessageOf(detail ?? title))
    : [refusalMessageOf()]
}

/**
 * Whether epr-backend refused the write because the registration's changes
 * are already applied.
 *
 * @param {Boom.Boom} error
 */
const isAlreadyApplied = (error) =>
  errorsIn(error.output.payload).some(
    ({ code }) => code === 'correction-exists'
  )

/**
 * @param {unknown} error
 * @param {number} status
 * @returns {error is Boom.Boom}
 */
const hasStatus = (error, status) =>
  Boom.isBoom(error) && error.output.statusCode === status

/**
 * @param {RegistrationToCorrect} registration
 * @param {{ preview?: CorrectionPreview, errors?: string[], previewAgain?: boolean }} [shown]
 */
const registrationViewOf = (
  registration,
  { preview, errors = [], previewAgain = false } = {}
) => ({
  registrationNumber: registration.registrationNumber,
  listUrl: orsUploadRoutes.apply,
  errorList: errors.map((text) => ({ text })),
  previewAgainUrl: previewAgain
    ? registrationAddressOf(registration.registrationNumber)
    : null,
  changeRows: registration.changes.map((change) => [
    { text: String(change.year) },
    { text: change.applicationReference ?? '' },
    { text: String(change.siteId) },
    { text: change.siteName ?? '' },
    { text: change.currentOrsId ?? '' },
    { text: change.newOrsId ?? 'A new one' }
  ]),
  preview: preview
    ? {
        changed: preview.changed,
        previewed: fingerprintOf(registration),
        outcomeRows: preview.sites.map((site) => [
          { text: String(site.siteId) },
          { text: site.previousOrsId ?? '' },
          { text: site.orsId },
          { text: site.outcome }
        ])
      }
    : null
})

/**
 * @param {ResponseToolkit} h
 * @param {HapiRequest} request
 * @param {Error} error
 */
const readFailure = (h, request, error) => {
  logger.error({ err: error, message: 'Failed to read the ORS ID changes' })
  return h.view(listView, {
    pageTitle: request.route.settings.app?.pageTitle,
    matchingUrl,
    error: readFailureMessage
  })
}

export const orsApplyListGetController = {
  /**
   * @param {HapiRequest & { query: { applied?: string } }} request
   * @param {ResponseToolkit} h
   */
  async handler(request, h) {
    try {
      const registrations = await readRegistrations(request)
      if (!registrations) {
        return toMatching(h)
      }
      const { applied } = request.query
      return h.view(listView, {
        pageTitle: request.route.settings.app?.pageTitle,
        matchingUrl,
        applied: registrations.corrections.some(
          ({ registrationNumber }) => registrationNumber === applied
        )
          ? applied
          : null,
        rows: registrationRows(registrations)
      })
    } catch (error) {
      return readFailure(h, request, error)
    }
  }
}

/**
 * Wraps a handler for one registration's page, which only a registration with
 * changes still to apply has. Any other sends the person back to the list.
 *
 * @template {HapiRequest & { params: RegistrationParams }} R
 * @param {(request: R, h: ResponseToolkit, registration: RegistrationToCorrect) => Promise<ResponseObject>} handle
 */
const forRegistrationToCorrect =
  (handle) =>
  /**
   * @param {R} request
   * @param {ResponseToolkit} h
   */
  async (request, h) => {
    /** @type {Registrations | null} */
    let registrations
    try {
      registrations = await readRegistrations(request)
    } catch (error) {
      return readFailure(h, request, error)
    }
    if (!registrations) {
      return toMatching(h)
    }
    const registration = toCorrectOf(
      registrations,
      request.params.registrationNumber
    )
    return registration
      ? handle(request, h, registration)
      : h.redirect(orsUploadRoutes.apply)
  }

export const orsApplyRegistrationGetController = {
  /** Asks the registration service what the registration's changes would do. */
  handler: forRegistrationToCorrect(async (request, h, registration) => {
    const pageTitle = request.route.settings.app?.pageTitle
    try {
      const preview = await previewCorrection(request, registration)
      return h.view(registrationView, {
        pageTitle,
        ...registrationViewOf(registration, { preview })
      })
    } catch (error) {
      logger.error({
        err: error,
        message: `Failed to preview the ORS ID changes of registration ${registration.registrationNumber}`
      })
      return h.view(registrationView, {
        pageTitle,
        ...registrationViewOf(registration, {
          errors: hasStatus(error, statusCodes.unprocessableEntity)
            ? refusalMessagesOf(error)
            : [previewFailureMessage]
        })
      })
    }
  })
}

export const orsApplyRegistrationPostController = {
  /**
   * Has the registration service apply the registration's changes, provided
   * they are the changes the person previewed.
   */
  handler: forRegistrationToCorrect(
    /** @param {HapiRequest & { params: RegistrationParams, payload: ApplyPayload }} request */
    async (request, h, registration) => {
      const pageTitle = request.route.settings.app?.pageTitle
      const { previewed } = request.payload
      if (previewed !== fingerprintOf(registration)) {
        return h.view(registrationView, {
          pageTitle,
          ...registrationViewOf(registration, {
            errors: [changedSincePreviewMessage],
            previewAgain: true
          })
        })
      }
      try {
        await applyCorrection(request, registration)
      } catch (error) {
        if (hasStatus(error, statusCodes.conflict) && isAlreadyApplied(error)) {
          return h.redirect(orsUploadRoutes.apply)
        }
        logger.error({
          err: error,
          message: `Failed to apply the ORS ID changes of registration ${registration.registrationNumber}`
        })
        return h.view(registrationView, {
          pageTitle,
          ...registrationViewOf(
            registration,
            hasStatus(error, statusCodes.unprocessableEntity)
              ? { errors: refusalMessagesOf(error) }
              : { errors: [unknownOutcomeMessage], previewAgain: true }
          )
        })
      }
      return h.redirect(
        `${orsUploadRoutes.apply}?${new URLSearchParams({ applied: registration.registrationNumber })}`
      )
    }
  )
}
