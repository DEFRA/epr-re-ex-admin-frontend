import escapeHtml from 'lodash/escape.js'
import Boom from '@hapi/boom'

import { statusCodes } from '#server/common/constants/status-codes.js'
import { formatDateTime } from '#server/common/helpers/formatters.js'
import { createLogger } from '#server/common/helpers/logging/logger.js'
import { reportUrlForYear } from '#server/common/helpers/report-year.js'
import { overseasSiteMatchRoutes } from './constants.js'
import { isBeforeFix, orsIdChangeList } from './ors-id-changes.js'
import {
  applyCorrection,
  correctionsOf,
  fingerprintOf,
  previewCorrection,
  registrationsToCorrect,
  sendCorrectionAgain
} from './ors-id-corrections.js'
import { yearOfDecidedSites } from './site-match-decisions.js'
import {
  fetchSitesToMatch,
  refreshRegistrationServiceSitesOf
} from './sites-to-match.js'

/**
 * @import { ResponseObject, ResponseToolkit } from '@hapi/hapi'
 * @import { HapiRequest } from '#server/common/hapi-types.js'
 * @import { AppliedAnswer, Correction, CorrectionPreview, RegistrationToCorrect, Warning } from './ors-id-corrections.js'
 * @import { OrsIdChange } from './ors-id-changes.js'
 * @import { RegistrationServiceSiteRow } from './controller.registration-service-download.js'
 */

/**
 * Each registration epr-backend has a correction for, and, once the list of
 * changes is ready, each registration with changes to apply, with the sites
 * the registration service holds.
 * @typedef {{
 *   ready: boolean,
 *   toCorrect: RegistrationToCorrect[],
 *   corrections: Correction[],
 *   registrationServiceRows: RegistrationServiceSiteRow[]
 * }} Registrations
 */

/** @typedef {{ registrationNumber: string }} RegistrationParams */

/**
 * The form that applies a registration's changes, naming the changes the
 * person previewed by their fingerprint.
 * @typedef {{ previewed: string }} ApplyPayload
 */

/** @typedef {{ text: string, href: string }} Link */

/**
 * A registration's changes to apply, and the correction applied to it before
 * them, where there was one.
 * @typedef {{
 *   registration: RegistrationToCorrect,
 *   appliedEarlier: Correction | null
 * }} ChangesPage
 */

/**
 * What the registration service said when it applied a registration's
 * changes, kept in the session until the list shows it.
 * @typedef {AppliedAnswer & { registrationNumber: string }} AppliedOutcome
 */

const appliedOutcomeKey = 'orsIdChangesApplied'

const logger = createLogger()

const listView = 'routes/overseas-site-match-decisions/apply'

const registrationView =
  'routes/overseas-site-match-decisions/apply-registration'

const readFailureMessage =
  'The ORS ID changes could not be read. Please try again.'

const previewFailureMessage =
  'The registration service could not say what the changes would do. Please try again.'

const changedSincePreviewMessage =
  'The changes have changed since you previewed them. Preview them again before applying them.'

const unknownOutcomeMessage =
  'Whether the ORS ID changes were applied is not known. Send them again to find out.'

const stillUnknownMessage =
  'The registration service did not answer, so whether the changes were applied is still not known. Please try again.'

/** @param {string} registrationNumber */
const registrationAddressOf = (registrationNumber) =>
  overseasSiteMatchRoutes.applyRegistration.replace(
    '{registrationNumber}',
    encodeURIComponent(registrationNumber)
  )

/** @param {string} registrationNumber */
const appliedAddressOf = (registrationNumber) =>
  `${overseasSiteMatchRoutes.apply}?${new URLSearchParams({ applied: registrationNumber })}`

/** @param {string} registrationNumber */
const sendAgainAddressOf = (registrationNumber) =>
  overseasSiteMatchRoutes.sendRegistrationAgain.replace(
    '{registrationNumber}',
    encodeURIComponent(registrationNumber)
  )

/**
 * @param {HapiRequest} request
 * @returns {Promise<Registrations>}
 */
const readRegistrations = async (request) => {
  const sites = await fetchSitesToMatch(request, yearOfDecidedSites)
  const list = orsIdChangeList(sites)
  return {
    ready: list.ready,
    toCorrect: list.ready ? registrationsToCorrect(list.changes) : [],
    corrections: correctionsOf(sites.appliedSites),
    registrationServiceRows: sites.registrationServiceRows
  }
}

/**
 * Reads the registration's sites again from the registration service before
 * reading the changes, so its page shows the registration as the registration
 * service holds it now, and reloading the page reads it again.
 *
 * @param {HapiRequest & { params: RegistrationParams }} request
 * @returns {Promise<Registrations>}
 */
const readRegistrationsAfresh = async (request) => {
  await refreshRegistrationServiceSitesOf(
    request,
    request.params.registrationNumber
  )
  return readRegistrations(request)
}

const matchingUrl = reportUrlForYear(
  overseasSiteMatchRoutes.matches,
  yearOfDecidedSites
)

/** @param {ResponseToolkit} h */
const toMatching = (h) => h.redirect(matchingUrl)

/**
 * @param {Registrations} registrations
 * @param {string} registrationNumber
 */
const correctionOf = ({ corrections }, registrationNumber) =>
  corrections.find(
    (correction) => correction.registrationNumber === registrationNumber
  ) ?? null

/**
 * @param {Registrations} registrations
 * @param {string} registrationNumber
 */
const changesOf = ({ toCorrect }, registrationNumber) =>
  toCorrect.find(
    (registration) => registration.registrationNumber === registrationNumber
  ) ?? null

/** @param {Correction} correction */
const senderOf = ({ appliedBy }) => appliedBy.name ?? appliedBy.email

/**
 * @param {Correction} correction
 * @param {RegistrationToCorrect | null} remaining - its changes still to apply
 */
const correctionStatusText = (correction, remaining) => {
  const sent = `${senderOf(correction)} on ${formatDateTime(correction.appliedAt)}`
  if (correction.status === 'pending') {
    return `Outcome not known: sent by ${sent}`
  }
  const applied = `Applied by ${sent}`
  return remaining
    ? `${applied}. Changes still to apply: ${remaining.changes.length}`
    : applied
}

/**
 * What the list offers to do with a registration whose changes were sent.
 *
 * @param {Correction} correction
 * @param {RegistrationToCorrect | null} remaining - its changes still to apply
 */
const correctionActionText = (correction, remaining) => {
  if (correction.status === 'pending') {
    return 'Send again'
  }
  return remaining ? 'Preview' : 'View'
}

/**
 * @param {string} text
 * @param {string} href
 * @param {string} registrationNumber
 */
const actionLinkHtml = (text, href, registrationNumber) =>
  `<a href="${escapeHtml(href)}" class="govuk-link">${text}<span class="govuk-visually-hidden"> registration ${escapeHtml(registrationNumber)}</span></a>`

/**
 * The table's rows, by registration number. A registration with a correction
 * shows its correction, whether or not it still has changes.
 *
 * @param {Registrations} registrations
 */
const registrationRows = (registrations) => {
  const { toCorrect, corrections } = registrations
  const notCorrected = toCorrect.filter(
    ({ registrationNumber }) => !correctionOf(registrations, registrationNumber)
  )
  return [
    ...notCorrected.map(
      ({ organisationNumber, registrationNumber, changes }) => ({
        registrationNumber,
        cells: [
          { text: registrationNumber },
          { text: organisationNumber },
          { text: String(changes.length) },
          { text: 'Not applied' },
          {
            html: actionLinkHtml(
              'Preview',
              registrationAddressOf(registrationNumber),
              registrationNumber
            )
          }
        ]
      })
    ),
    ...corrections.map((correction) => {
      const { organisationNumber, registrationNumber, changes } = correction
      const remaining = changesOf(registrations, registrationNumber)
      return {
        registrationNumber,
        cells: [
          { text: registrationNumber },
          { text: organisationNumber },
          { text: String(changes.length) },
          { text: correctionStatusText(correction, remaining) },
          {
            html: actionLinkHtml(
              correctionActionText(correction, remaining),
              registrationAddressOf(registrationNumber),
              registrationNumber
            )
          }
        ]
      }
    })
  ]
    .sort((a, b) => a.registrationNumber.localeCompare(b.registrationNumber))
    .map(({ cells }) => cells)
}

/**
 * An error in an error document from epr-backend. A refusal gives the
 * registration service's reason in its detail, and points at the change it
 * concerns where it concerns one.
 * @typedef {{
 *   code?: string,
 *   title: string,
 *   detail?: string,
 *   source?: { pointer?: string }
 * }} BackendError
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

const changePointer = /^\/data\/attributes\/changes\/(\d+)$/

/**
 * A copy of a site, by its year and site ID, in the order of the changes sent.
 * @typedef {{ year: number, siteId: number }} ChangedCopy
 */

/**
 * The site and year of the change an error points at, where it points at one.
 *
 * @param {BackendError} error
 * @param {ChangedCopy[]} copies
 */
const siteOf = ({ source }, copies) => {
  const index = changePointer.exec(source?.pointer ?? '')?.[1]
  const copy = index === undefined ? undefined : copies[Number(index)]
  return copy ? `site ${copy.siteId} in ${copy.year}` : null
}

/** @param {BackendError} error */
const refusalSentenceOf = ({ code, title, detail }) =>
  code === 'registration-service-refused'
    ? `The registration service refused the changes: ${detail ?? title}`
    : `The changes cannot be applied: ${title}`

/**
 * The messages in epr-backend's refusal, one for each reason, naming the
 * sites each reason concerns.
 *
 * @param {Boom.Boom} error
 * @param {ChangedCopy[]} copies - the copies the changes sent were to
 */
const refusalMessagesOf = (error, copies) => {
  const errors = errorsIn(error.output.payload)
  if (errors.length === 0) {
    return ['The registration service refused the changes.']
  }
  /** @type {Map<string, string[]>} */
  const sitesBySentence = new Map()
  for (const backendError of errors) {
    const sentence = refusalSentenceOf(backendError)
    const sites = sitesBySentence.get(sentence) ?? []
    const site = siteOf(backendError, copies)
    sitesBySentence.set(
      sentence,
      site && !sites.includes(site) ? [...sites, site] : sites
    )
  }
  return [...sitesBySentence].map(([sentence, sites]) =>
    sites.length ? `${sentence} (${sites.join(', ')})` : sentence
  )
}

/**
 * @param {unknown} error
 * @param {number} status
 * @returns {error is Boom.Boom}
 */
const hasStatus = (error, status) =>
  Boom.isBoom(error) && error.output.statusCode === status

const beforeFixTag =
  '<strong class="govuk-tag govuk-tag--yellow">Before fix</strong>'

/**
 * When the change's application was created, marked where that was before the
 * fix.
 *
 * @param {Pick<OrsIdChange, 'applicationCreatedAt'>} change
 */
const createdCellOf = (change) => {
  const { applicationCreatedAt } = change
  const created = applicationCreatedAt
    ? escapeHtml(formatDateTime(applicationCreatedAt))
    : ''
  return isBeforeFix(change)
    ? { html: [created, beforeFixTag].filter(Boolean).join(' ') }
    : { html: created }
}

/**
 * The page of a registration with changes to apply, saying who applied
 * changes to it earlier, where someone did.
 *
 * @param {ChangesPage} page
 * @param {{ preview?: CorrectionPreview, errors?: string[], again?: Link }} shown
 */
const registrationViewOf = (
  { registration, appliedEarlier },
  { preview, errors = [], again }
) => ({
  registrationNumber: registration.registrationNumber,
  listUrl: overseasSiteMatchRoutes.apply,
  errorList: errors.map((text) => ({ text })),
  again: again ?? null,
  appliedEarlier: appliedEarlier
    ? {
        appliedBy: senderOf(appliedEarlier),
        appliedAt: formatDateTime(appliedEarlier.appliedAt)
      }
    : null,
  changeRows: registration.changes.map((change) => [
    { text: String(change.year) },
    { text: change.applicationReference ?? '' },
    createdCellOf(change),
    { text: String(change.siteId) },
    { text: change.siteName ?? '' },
    { text: change.currentOrsId ?? '' },
    { text: change.newOrsId ?? 'A new one' }
  ]),
  preview: preview
    ? {
        changed: preview.pairs.some(({ from, to }) => from !== to),
        previewed: fingerprintOf(registration),
        outcomeRows: preview.pairs.map(({ from, to, outcome, years }) => [
          { text: from },
          { text: to },
          { text: outcome },
          { text: years.join(', ') }
        ]),
        warnings: preview.warnings.map(warningText)
      }
    : null
})

/**
 * The page of a registration whose changes were sent with an outcome not
 * known, offering to send them again.
 *
 * @param {Correction} correction
 * @param {string[]} [errors]
 */
const pendingViewOf = (correction, errors = []) => ({
  registrationNumber: correction.registrationNumber,
  listUrl: overseasSiteMatchRoutes.apply,
  errorList: errors.map((text) => ({ text })),
  pending: {
    sentBy: senderOf(correction),
    sentAt: formatDateTime(correction.appliedAt),
    sendAgainUrl: sendAgainAddressOf(correction.registrationNumber),
    changeRows: correction.changes.map(({ copy, currentOrsId, newOrsId }) => [
      { text: String(copy.year) },
      { text: copy.applicationReference ?? '' },
      { text: String(copy.siteId) },
      { text: currentOrsId },
      { text: newOrsId ?? 'A new one' }
    ])
  }
})

/**
 * The page of a registration whose changes were applied, listing the sites the
 * registration service holds for it, in the order it gives them.
 *
 * @param {Correction} correction
 * @param {RegistrationServiceSiteRow[]} sites
 */
const appliedViewOf = (correction, sites) => ({
  registrationNumber: correction.registrationNumber,
  listUrl: overseasSiteMatchRoutes.apply,
  errorList: [],
  applied: {
    appliedBy: senderOf(correction),
    appliedAt: formatDateTime(correction.appliedAt),
    siteRows: sites.map((site) => [
      { text: String(site.year) },
      { text: site.applicationReference ?? '' },
      { text: String(site.siteId) },
      { text: site.overseasReprocessorName ?? '' },
      { text: site.orsId ?? '' }
    ])
  }
})

/** @param {Warning} warning */
const warningText = ({ code, detail, orsIds }) =>
  [detail ?? code, orsIds?.join(', ')].filter(Boolean).join(': ')

/**
 * What the list shows of what the registration service said when it applied
 * a registration's changes.
 *
 * @param {AppliedOutcome} outcome
 */
const outcomeViewOf = ({ warnings, applications }) => ({
  warnings: warnings.map(warningText),
  applications: applications.map(
    ({ year, applicationReference, accreditationNumber }) =>
      [year, applicationReference, accreditationNumber]
        .filter(Boolean)
        .join(', ')
  )
})

/**
 * Reads the registration's sites again from the registration service, so the
 * pages show what applying did. Where they cannot be read, the pages show the
 * read they have until it expires.
 *
 * @param {HapiRequest} request
 * @param {string} registrationNumber
 */
const refreshSitesOf = async (request, registrationNumber) => {
  try {
    await refreshRegistrationServiceSitesOf(request, registrationNumber)
  } catch (error) {
    logger.warn({
      err: error,
      message: `Failed to read the registration service sites of registration ${registrationNumber} again after applying its ORS ID changes`
    })
  }
}

/**
 * Keeps what the registration service said until the list shows it, and goes
 * to the list.
 *
 * @param {HapiRequest} request
 * @param {ResponseToolkit} h
 * @param {string} registrationNumber
 * @param {AppliedAnswer} answer
 */
const toAppliedList = async (request, h, registrationNumber, answer) => {
  await refreshSitesOf(request, registrationNumber)
  /** @type {AppliedOutcome} */
  const outcome = { registrationNumber, ...answer }
  request.yar.set(appliedOutcomeKey, outcome)
  return h.redirect(appliedAddressOf(registrationNumber))
}

/** @param {string} registrationNumber */
const sendAgainLink = (registrationNumber) => ({
  text: 'Find out whether they were applied',
  href: registrationAddressOf(registrationNumber)
})

/** @param {string} registrationNumber */
const previewAgainLink = (registrationNumber) => ({
  text: 'Preview the changes again',
  href: registrationAddressOf(registrationNumber)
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

/**
 * The outcome to show beside the registration the list shows applied, when it
 * is that registration's.
 *
 * @param {AppliedOutcome | null} outcome
 * @param {string} registrationNumber
 */
const outcomeShownFor = (outcome, registrationNumber) =>
  outcome?.registrationNumber === registrationNumber
    ? outcomeViewOf(outcome)
    : null

export const orsApplyListGetController = {
  /**
   * @param {HapiRequest & { query: { applied?: string } }} request
   * @param {ResponseToolkit} h
   */
  async handler(request, h) {
    try {
      const registrations = await readRegistrations(request)
      if (!registrations.ready && registrations.corrections.length === 0) {
        return toMatching(h)
      }
      const { applied } = request.query
      const appliedCorrection = applied
        ? correctionOf(registrations, applied)
        : null
      /** @type {AppliedOutcome | null} */
      const outcome = request.yar.get(appliedOutcomeKey, true)
      const isApplied =
        appliedCorrection !== null && appliedCorrection.status !== 'pending'
      return h.view(listView, {
        pageTitle: request.route.settings.app?.pageTitle,
        matchingUrl,
        ready: registrations.ready,
        applied: isApplied ? applied : null,
        outcome: isApplied
          ? outcomeShownFor(outcome, appliedCorrection.registrationNumber)
          : null,
        rows: registrationRows(registrations)
      })
    } catch (error) {
      return readFailure(h, request, error)
    }
  }
}

/**
 * What one registration's page shows: a correction with its outcome not
 * known, changes to apply, or an applied correction that leaves none, with the
 * sites the registration service holds for the registration.
 * @typedef {{ correction: Correction }
 *   | ChangesPage
 *   | { applied: Correction, sites: RegistrationServiceSiteRow[] }} RegistrationPage
 */

/**
 * Wraps a handler for one registration's page. A registration whose changes
 * were sent has one, whether or not their outcome is known, and so does a
 * registration with changes to apply. Any other sends the person back to the
 * list, or to the matching while the list of changes is not ready.
 *
 * @template {HapiRequest & { params: RegistrationParams }} R
 * @param {(request: R, h: ResponseToolkit, page: RegistrationPage) => Promise<ResponseObject>} handle
 * @param {(request: R) => Promise<Registrations>} [read] - how the changes are read
 */
const forRegistrationPage =
  (handle, read = readRegistrations) =>
  /**
   * @param {R} request
   * @param {ResponseToolkit} h
   */
  async (request, h) => {
    /** @type {Registrations} */
    let registrations
    try {
      registrations = await read(request)
    } catch (error) {
      return readFailure(h, request, error)
    }
    const { registrationNumber } = request.params
    const correction = correctionOf(registrations, registrationNumber)
    if (correction?.status === 'pending') {
      return handle(request, h, { correction })
    }
    const registration = changesOf(registrations, registrationNumber)
    if (registration) {
      return handle(request, h, { registration, appliedEarlier: correction })
    }
    if (correction) {
      return handle(request, h, {
        applied: correction,
        sites: registrations.registrationServiceRows.filter(
          (row) => row.registrationNumber === registrationNumber
        )
      })
    }
    return registrations.ready
      ? h.redirect(overseasSiteMatchRoutes.apply)
      : toMatching(h)
  }

/**
 * Wraps a handler for a registration with changes to apply, as the
 * registration service holds it now. A registration with none left, or with
 * an outcome not known, goes to its page.
 *
 * @template {HapiRequest & { params: RegistrationParams }} R
 * @param {(request: R, h: ResponseToolkit, page: ChangesPage) => Promise<ResponseObject>} handle
 */
const forRegistrationToCorrect = (handle) =>
  forRegistrationPage(
    /**
     * @param {R} request
     * @param {ResponseToolkit} h
     * @param {RegistrationPage} page
     */
    async (request, h, page) =>
      'registration' in page
        ? handle(request, h, page)
        : h.redirect(registrationAddressOf(request.params.registrationNumber)),
    readRegistrationsAfresh
  )

export const orsApplyRegistrationGetController = {
  /**
   * Asks the registration service what the registration's changes would do,
   * or offers to check a registration whose outcome is not known.
   */
  handler: forRegistrationPage(async (request, h, page) => {
    const pageTitle = request.route.settings.app?.pageTitle
    if ('correction' in page) {
      return h.view(registrationView, {
        pageTitle,
        ...pendingViewOf(page.correction)
      })
    }
    if ('applied' in page) {
      return h.view(registrationView, {
        pageTitle,
        ...appliedViewOf(page.applied, page.sites)
      })
    }
    const { registration } = page
    try {
      const preview = await previewCorrection(request, registration)
      return h.view(registrationView, {
        pageTitle,
        ...registrationViewOf(page, { preview })
      })
    } catch (error) {
      logger.error({
        err: error,
        message: `Failed to preview the ORS ID changes of registration ${registration.registrationNumber}`
      })
      return h.view(registrationView, {
        pageTitle,
        ...registrationViewOf(page, {
          errors: hasStatus(error, statusCodes.unprocessableEntity)
            ? refusalMessagesOf(error, registration.changes)
            : [previewFailureMessage]
        })
      })
    }
  }, readRegistrationsAfresh)
}

export const orsApplyRegistrationPostController = {
  /**
   * Has the registration service apply the registration's changes, provided
   * they are the changes the person previewed.
   */
  handler: forRegistrationToCorrect(
    /** @param {HapiRequest & { params: RegistrationParams, payload: ApplyPayload }} request */
    async (request, h, page) => {
      const pageTitle = request.route.settings.app?.pageTitle
      const { registration } = page
      const { registrationNumber } = registration
      if (request.payload.previewed !== fingerprintOf(registration)) {
        return h.view(registrationView, {
          pageTitle,
          ...registrationViewOf(page, {
            errors: [changedSincePreviewMessage],
            again: previewAgainLink(registrationNumber)
          })
        })
      }
      /** @type {AppliedAnswer} */
      let answer
      try {
        answer = await applyCorrection(request, registration)
      } catch (error) {
        logger.error({
          err: error,
          message: `Failed to apply the ORS ID changes of registration ${registrationNumber}`
        })
        return h.view(registrationView, {
          pageTitle,
          ...registrationViewOf(
            page,
            hasStatus(error, statusCodes.unprocessableEntity)
              ? { errors: refusalMessagesOf(error, registration.changes) }
              : {
                  errors: [unknownOutcomeMessage],
                  again: sendAgainLink(registrationNumber)
                }
          )
        })
      }
      return toAppliedList(request, h, registrationNumber, answer)
    }
  )
}

export const orsSendRegistrationAgainPostController = {
  /**
   * Sends the changes of a registration whose outcome is not known again,
   * which finds out what the registration service did with them.
   *
   * @param {HapiRequest & { params: RegistrationParams }} request
   * @param {ResponseToolkit} h
   */
  async handler(request, h) {
    /** @type {Registrations} */
    let registrations
    try {
      registrations = await readRegistrations(request)
    } catch (error) {
      return readFailure(h, request, error)
    }
    const correction = correctionOf(
      registrations,
      request.params.registrationNumber
    )
    if (correction?.status !== 'pending') {
      return h.redirect(overseasSiteMatchRoutes.apply)
    }
    const { registrationNumber } = correction
    /** @type {AppliedAnswer} */
    let answer
    try {
      answer = await sendCorrectionAgain(request, correction)
    } catch (error) {
      logger.error({
        err: error,
        message: `Failed to send the ORS ID changes of registration ${registrationNumber} again`
      })
      return h.view(registrationView, {
        pageTitle: request.route.settings.app?.pageTitle,
        ...pendingViewOf(
          correction,
          hasStatus(error, statusCodes.unprocessableEntity)
            ? refusalMessagesOf(
                error,
                correction.changes.map(({ copy }) => copy)
              )
            : [stillUnknownMessage]
        )
      })
    }
    return toAppliedList(request, h, registrationNumber, answer)
  }
}
