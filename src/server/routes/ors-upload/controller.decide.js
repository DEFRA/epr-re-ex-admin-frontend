import { formatDate } from '#config/nunjucks/filters/format-date.js'
import { createLogger } from '#server/common/helpers/logging/logger.js'
import { toDisplayValue } from '#server/common/helpers/overseas-site-display.js'
import { orsUploadRoutes } from './constants.js'
import { recordSiteMatchDecision } from './record-site-match-decision.js'
import { sitesToDecide } from './site-decision-queue.js'
import { fieldLabels, siteDifferencesHtml } from './site-differences.js'
import {
  changesSinceDecision,
  isCopyNamed,
  registrationOf,
  yearOfDecidedSites
} from './site-match-decisions.js'
import {
  applicationsText,
  checkTexts,
  nearMatchReasonText,
  orsIdText,
  siteText
} from './site-match-text.js'
import {
  RegistrationServiceError,
  fetchSitesToMatch,
  matchingErrorMessage
} from './sites-to-match.js'

/**
 * @import { ResponseToolkit } from '@hapi/hapi'
 * @import { HapiRequest } from '#server/common/hapi-types.js'
 * @import { OverseasSiteRow } from './overseas-sites-csv.js'
 * @import { RegistrationServiceSiteRow } from './controller.registration-service-download.js'
 * @import { Candidate, RegistrationServiceSite, SiteApplication } from './overseas-site-matching.js'
 * @import { SiteToDecide } from './site-decision-queue.js'
 * @import { SiteField, SiteMatchDecision } from './site-match-decisions.js'
 * @import { SitesToMatch } from './sites-to-match.js'
 */

/**
 * The 2026 sites read for the page, and those a person must decide, in the
 * order they are asked about.
 * @typedef {SitesToMatch & { queue: SiteToDecide[] }} DecideQueue
 */

/**
 * @typedef {{ registrationNumber: string, orsId: string }} SiteParams
 */

const logger = createLogger()

const view = 'routes/ors-upload/decide'

const noneChoice = 'none'

const notRecordedMessage = 'Your decision was not recorded. Please try again.'

const choiceChangedMessage =
  'The registration service site you chose has changed. Choose again.'

/** @type {Record<SiteField | 'orsId', string>} */
const changeLabels = { ...fieldLabels, orsId: 'ORS ID' }

/** @param {OverseasSiteRow} site */
const addressOfSite = ({ registrationNumber, orsId }) =>
  `${orsUploadRoutes.decide}/${encodeURIComponent(String(registrationNumber))}/${encodeURIComponent(String(orsId))}`

/**
 * @param {HapiRequest} request
 * @returns {Promise<DecideQueue>}
 */
const readQueue = async (request) => {
  const sites = await fetchSitesToMatch(request, yearOfDecidedSites)
  return {
    ...sites,
    queue: sitesToDecide(
      sites.reExRows,
      sites.registrationServiceRows,
      sites.decisions
    )
  }
}

/**
 * @param {SiteToDecide[]} queue
 * @param {SiteParams} params
 */
const indexOfSite = (queue, { registrationNumber, orsId }) =>
  queue.findIndex(
    ({ site }) =>
      site.registrationNumber === registrationNumber && site.orsId === orsId
  )

/**
 * The address of the site after this one, coming back round to the first, or
 * of the queue when no other site needs a person.
 *
 * @param {SiteToDecide[]} queue
 * @param {number} index
 */
const nextAddress = (queue, index) =>
  queue.length > 1
    ? addressOfSite(queue[(index + 1) % queue.length].site)
    : orsUploadRoutes.decide

/** @param {Pick<SiteApplication, 'year' | 'applicationReference' | 'siteId'>} application */
const choiceOf = ({ year, applicationReference, siteId }) =>
  `${year}|${applicationReference ?? ''}|${siteId}`

/**
 * @param {Candidate} candidate
 * @param {string} choice
 */
const isChosen = (candidate, choice) =>
  candidate.site.applications.some(
    (application) => choiceOf(application) === choice
  )

/**
 * The registration service rows of a candidate's copies, in the order of its
 * applications.
 *
 * @param {RegistrationServiceSite} candidateSite
 * @param {RegistrationServiceSiteRow[]} rows
 */
const copiesOf = (candidateSite, rows) =>
  candidateSite.applications.flatMap((application) =>
    rows.filter(
      (row) =>
        registrationOf(row) === registrationOf(candidateSite) &&
        choiceOf(row) === choiceOf(application)
    )
  )

/** @param {string[]} labels */
const listText = (labels) =>
  labels.length > 1
    ? `${labels.slice(0, -1).join(', ')} and ${labels.at(-1)}`
    : labels.join('')

/** @param {(SiteField | 'orsId')[]} fields */
const fieldsChangedText = (fields) => {
  const labels = [...new Set(fields)].map((field) => changeLabels[field])
  return `${listText(labels)} ${labels.length > 1 ? 'have' : 'has'} changed`
}

/** @param {ReturnType<typeof changesSinceDecision>} changes */
const whatChangedText = (changes) => {
  const copyFields = changes.copies.flatMap(({ changed }) => changed)
  const parts = [
    ...(changes.site.length
      ? [`the 2026 site's ${fieldsChangedText(changes.site)}`]
      : []),
    ...(copyFields.length
      ? [
          `the chosen registration service site's ${fieldsChangedText(copyFields)}`
        ]
      : []),
    ...(changes.gone.length
      ? ['a registration service site it chose has gone']
      : [])
  ]
  return parts.length
    ? listText(parts)
    : 'another decision chose the same registration service site, or that site gained a copy the decision does not name'
}

/** @param {SiteMatchDecision} decision */
const decidedOnText = ({ decidedBy, decidedAt, reason }) =>
  [
    `Decided by ${decidedBy.name ?? decidedBy.email} on ${formatDate(decidedAt, 'd MMMM yyyy')}`,
    reason
  ]
    .filter(Boolean)
    .join(': ')

/** @param {SiteToDecide} toDecide */
const whyText = ({ pairedWith, checks, numberAlsoHeldBy }) => {
  const where = pairedWith
    ? `Paired with ORS ID ${orsIdText(pairedWith.orsId)}, ${siteText(pairedWith)} in the registration service`
    : 'In re-ex only'
  return [
    where,
    ...(numberAlsoHeldBy
      ? [
          `ORS ID ${orsIdText(numberAlsoHeldBy.orsId)}, ${siteText(numberAlsoHeldBy)} in the registration service keeps its ORS ID`
        ]
      : []),
    ...(checks.length
      ? [`Check: ${checks.map((check) => checkTexts[check]).join(', ')}`]
      : [])
  ].join('. ')
}

/** @param {OverseasSiteRow} site */
const addressText = (site) =>
  [
    site.addressLine1,
    site.addressLine2,
    site.cityOrTown,
    site.stateProvinceOrRegion,
    site.postcode
  ]
    .filter(Boolean)
    .join(', ')

/** @param {OverseasSiteRow} site */
const detailsRows = (site) => [
  { key: { text: 'Address' }, value: { text: addressText(site) } },
  {
    key: { text: 'Country' },
    value: { text: toDisplayValue(site.destinationCountry) }
  },
  {
    key: { text: 'Packaging waste category' },
    value: { text: toDisplayValue(site.packagingWasteCategory) }
  }
]

/**
 * What choosing a candidate does to its ORS ID. A candidate has the same ORS
 * ID as the 2026 site if any of its applications carries it.
 *
 * @param {OverseasSiteRow} site
 * @param {Candidate} candidate
 */
const consequenceText = (site, candidate) =>
  candidate.site.applications.some(({ orsId }) => orsId === site.orsId)
    ? `ORS ID stays ${site.orsId}`
    : `ORS ID changes from ${orsIdText(candidate.site.orsId)} to ${site.orsId}`

/**
 * @param {OverseasSiteRow} site
 * @param {Candidate} candidate
 */
const pairingText = (site, { pairedWith }) => {
  if (pairedWith === site) {
    return 'Paired with this 2026 site now'
  }
  return pairedWith
    ? `Already paired with 2026 site ${orsIdText(pairedWith.orsId)}, ${siteText(pairedWith)}`
    : null
}

/**
 * The copies of a stale decision that a candidate holds, with what changed in
 * each.
 *
 * @param {Candidate} candidate
 * @param {ReturnType<typeof changesSinceDecision> | null} changes
 */
const chosenCopiesOf = (candidate, changes) =>
  (changes?.copies ?? []).filter(({ seen }) =>
    candidate.site.applications.some((application) =>
      isCopyNamed(application, seen)
    )
  )

/**
 * @param {OverseasSiteRow} site
 * @param {ReturnType<typeof changesSinceDecision> | null} changes
 * @returns {(candidate: Candidate) => object}
 */
const candidateView = (site, changes) => (candidate) => {
  const chosenCopies = chosenCopiesOf(candidate, changes)
  const changedFields = chosenCopies.flatMap(({ changed }) => changed)
  return {
    name: toDisplayValue(candidate.site.overseasReprocessorName),
    orsId: orsIdText(candidate.site.orsId),
    applications: applicationsText(candidate.site),
    shares: candidate.reason
      ? nearMatchReasonText(candidate.reason, [site, candidate.site])
      : 'nothing that pairs sites',
    pairing: pairingText(site, candidate),
    differencesHtml: candidate.differences.length
      ? siteDifferencesHtml([site, candidate.site], candidate.differences)
      : null,
    consequence: consequenceText(site, candidate),
    unpairs:
      candidate.pairedWith && candidate.pairedWith !== site
        ? `Unpairs 2026 site ${orsIdText(candidate.pairedWith.orsId)}`
        : null,
    chosenBefore: chosenCopies.length > 0,
    changedSince: changedFields.length
      ? `Changed since the decision: ${listText([...new Set(changedFields)].map((field) => changeLabels[field]))}`
      : null,
    choice: choiceOf(candidate.site.applications[0])
  }
}

/**
 * @param {DecideQueue} read
 * @param {number} index
 * @param {string} [error]
 */
const siteView = (read, index, error) => {
  const toDecide = read.queue[index]
  const { site, staleDecision } = toDecide
  const changes = staleDecision
    ? changesSinceDecision(staleDecision, site, read.registrationServiceRows)
    : null
  return {
    error,
    siteHeading: `Registration ${site.registrationNumber}, 2026 ORS ID ${site.orsId}`,
    siteName: toDisplayValue(site.overseasReprocessorName),
    siteDetails: [
      ...detailsRows(site),
      {
        key: { text: 'Why it needs a person' },
        value: { text: whyText(toDecide) }
      }
    ],
    stillToDecide: `${read.queue.length} ${read.queue.length === 1 ? 'site still needs' : 'sites still need'} a person.`,
    staleDecision:
      staleDecision && changes
        ? {
            decided: decidedOnText(staleDecision),
            changed: `Since then, ${whatChangedText(changes)}. Check it again.`
          }
        : null,
    candidates: toDecide.candidates.map(candidateView(site, changes)),
    noneChoice,
    postUrl: addressOfSite(site),
    skipUrl: nextAddress(read.queue, index)
  }
}

/** @param {Error} error */
const readErrorMessage = (error) =>
  error instanceof RegistrationServiceError
    ? error.message
    : matchingErrorMessage

/**
 * @param {ResponseToolkit} h
 * @param {HapiRequest} request
 * @param {Error} error
 */
const readFailure = (h, request, error) => {
  logger.error({
    err: error,
    message: 'Failed to read the overseas sites to decide'
  })
  return h.view(view, {
    pageTitle: request.route.settings.app?.pageTitle,
    error: readErrorMessage(error)
  })
}

export const orsDecideQueueGetController = {
  /**
   * @param {HapiRequest} request
   * @param {ResponseToolkit} h
   */
  async handler(request, h) {
    try {
      const { queue } = await readQueue(request)
      return queue.length
        ? h.redirect(addressOfSite(queue[0].site))
        : h.view(view, {
            pageTitle: request.route.settings.app?.pageTitle,
            nothingToDecide: true
          })
    } catch (error) {
      return readFailure(h, request, error)
    }
  }
}

export const orsDecideSiteGetController = {
  /**
   * @param {HapiRequest & { params: SiteParams }} request
   * @param {ResponseToolkit} h
   */
  async handler(request, h) {
    try {
      const read = await readQueue(request)
      const index = indexOfSite(read.queue, request.params)
      return index === -1
        ? h.redirect(orsUploadRoutes.decide)
        : h.view(view, {
            pageTitle: request.route.settings.app?.pageTitle,
            ...siteView(read, index)
          })
    } catch (error) {
      return readFailure(h, request, error)
    }
  }
}

export const orsDecideSitePostController = {
  /**
   * @param {HapiRequest & {
   *   params: SiteParams,
   *   payload: { choice: string, reason: string }
   * }} request
   * @param {ResponseToolkit} h
   */
  async handler(request, h) {
    const pageTitle = request.route.settings.app?.pageTitle
    /** @type {DecideQueue} */
    let read
    try {
      read = await readQueue(request)
    } catch (error) {
      return readFailure(h, request, error)
    }
    const index = indexOfSite(read.queue, request.params)
    if (index === -1) {
      return h.redirect(orsUploadRoutes.decide)
    }
    const { choice, reason } = request.payload
    const toDecide = read.queue[index]
    const chosen = toDecide.candidates.find((candidate) =>
      isChosen(candidate, choice)
    )
    if (choice !== noneChoice && !chosen) {
      return h.view(view, {
        pageTitle,
        ...siteView(read, index, choiceChangedMessage)
      })
    }
    try {
      await recordSiteMatchDecision(
        request,
        {
          site: toDecide.site,
          copies: chosen
            ? copiesOf(chosen.site, read.registrationServiceRows)
            : [],
          reason
        },
        toDecide.staleDecision !== undefined
      )
    } catch (error) {
      logger.error({
        err: error,
        message: 'Failed to record an overseas site match decision'
      })
      return h.view(view, {
        pageTitle,
        ...siteView(read, index, notRecordedMessage)
      })
    }
    return h.redirect(nextAddress(read.queue, index))
  }
}
