import { formatDate } from '#config/nunjucks/filters/format-date.js'
import { createLogger } from '#server/common/helpers/logging/logger.js'
import { toDisplayValue } from '#server/common/helpers/overseas-site-display.js'
import { orsUploadRoutes } from './constants.js'
import { recordSiteMatchDecision } from './record-site-match-decision.js'
import { decidableSites } from './site-decision-queue.js'
import { fieldLabels, siteDifferencesHtml } from './site-differences.js'
import {
  changesSinceDecision,
  isCopyNamed,
  registrationOf,
  yearOfDecidedSites
} from './site-match-decisions.js'
import {
  applicationsText,
  checksText,
  nearMatchReasonText,
  orsIdText,
  siteText
} from './site-match-text.js'
import { fetchSitesToMatch, readFailureMessage } from './sites-to-match.js'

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
 * The sites read for the page, every 2026 site a person can decide, and those
 * that need a person, in the order they are asked about.
 * @typedef {SitesToMatch & { sites: SiteToDecide[], queue: SiteToDecide[] }} DecideQueue
 */

/** @typedef {{ registrationNumber: string, orsId: string }} SiteParams */

/** @typedef {{ choice: string, reason: string }} DecisionForm */

/** @typedef {ReturnType<typeof changesSinceDecision>} ChangesSinceDecision */

/**
 * A decision about the site that has gone stale, and what has changed since.
 * @typedef {{ decision: SiteMatchDecision, changes: ChangesSinceDecision }} StaleDecision
 */

/**
 * A candidate as the page shows it. A candidate another site's decision chose
 * offers no choice, only a link to that site.
 * @typedef {{
 *   name: string,
 *   orsId: string,
 *   applications: string,
 *   shares: string,
 *   pairing: string | null,
 *   decidedFor: { text: string, href: string } | null,
 *   differencesHtml: string | null,
 *   consequence: string,
 *   unpairs: string | null,
 *   chosenBefore: boolean,
 *   changedSince: string | null,
 *   choice: string | null
 * }} CandidateView
 */

const logger = createLogger()

const view = 'routes/ors-upload/decide'

const noneChoice = 'none'

const notRecordedMessage = 'Your decision was not recorded. Please try again.'

const choiceChangedMessage =
  'The registration service site you chose has changed. Choose again.'

const choiceDecidedElsewhereMessage =
  'Another 2026 site is decided to be the registration service site you chose. Change that decision first.'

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
  const read = await fetchSitesToMatch(request, yearOfDecidedSites)
  const sites = decidableSites(
    read.reExRows,
    read.registrationServiceRows,
    read.decisions
  )
  return {
    ...read,
    sites,
    queue: sites.filter(({ needsPerson }) => needsPerson)
  }
}

/**
 * @param {SiteToDecide[]} sites
 * @param {SiteParams} params
 */
const findSite = (sites, { registrationNumber, orsId }) =>
  sites.find(
    ({ site }) =>
      site.registrationNumber === registrationNumber && site.orsId === orsId
  )

/**
 * The address of the next site in the queue that still needs a person, coming
 * back round to the first, or of the queue when no other site does.
 *
 * @param {SiteToDecide[]} queue
 * @param {SiteToDecide} toDecide
 * @param {(site: OverseasSiteRow) => boolean} [stillNeedsPerson]
 */
const nextAddress = (queue, toDecide, stillNeedsPerson = () => true) => {
  const index = queue.indexOf(toDecide)
  const next = [...queue.slice(index + 1), ...queue.slice(0, index)].find(
    (other) => other !== toDecide && stillNeedsPerson(other.site)
  )
  return next ? addressOfSite(next.site) : orsUploadRoutes.decide
}

/**
 * The address of the site to open once a decision is recorded: the next in
 * the queue as it was that still needs a person, read again since the
 * decision may have changed which do.
 *
 * @param {HapiRequest} request
 * @param {SiteToDecide[]} queue
 * @param {SiteToDecide} decided
 */
const addressAfterDecision = async (request, queue, decided) => {
  try {
    const { queue: queueNow } = await readQueue(request)
    const stillQueued = new Set(queueNow.map(({ site }) => addressOfSite(site)))
    return nextAddress(queue, decided, (site) =>
      stillQueued.has(addressOfSite(site))
    )
  } catch {
    return orsUploadRoutes.decide
  }
}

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
 * The 2026 site, other than this one, whose decision chose the candidate and
 * holds, or is stale only because another decision chose it too.
 *
 * @param {OverseasSiteRow} site
 * @param {Candidate} candidate
 */
const decidedForOtherSite = (site, { chosenBy }) =>
  chosenBy.find((chooser) => chooser !== site) ?? null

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
const fieldsText = (fields) =>
  listText([...new Set(fields)].map((field) => changeLabels[field]))

/** @param {(SiteField | 'orsId')[]} fields */
const fieldsChangedText = (fields) =>
  `${fieldsText(fields)} ${new Set(fields).size > 1 ? 'have' : 'has'} changed`

/** @param {OverseasSiteRow} site */
const decisionForText = (site) =>
  `the decision for 2026 site ${orsIdText(site.orsId)}, ${siteText(site)} chose the same registration service site`

/**
 * @param {ChangesSinceDecision} changes
 * @param {OverseasSiteRow[]} contestedBy - the other 2026 sites whose decisions chose the same registration service site
 */
const whatChangedText = (changes, contestedBy) => {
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
      : []),
    ...contestedBy.map(decisionForText)
  ]
  return parts.length
    ? listText(parts)
    : 'the registration service site it chose has gained a copy the decision does not name'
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
const whyText = ({ pairedWith, checks, numberAlsoHeldBy }) =>
  [
    pairedWith
      ? `Paired with ORS ID ${orsIdText(pairedWith.orsId)}, ${siteText(pairedWith)} in the registration service`
      : 'In re-ex only',
    ...(numberAlsoHeldBy
      ? [
          `ORS ID ${orsIdText(numberAlsoHeldBy.orsId)}, ${siteText(numberAlsoHeldBy)} in the registration service keeps its ORS ID`
        ]
      : []),
    ...(checks.length ? [checksText(checks)] : [])
  ].join('. ')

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

/** @param {SiteToDecide} toDecide */
const detailsRows = (toDecide) => [
  { key: { text: 'Address' }, value: { text: addressText(toDecide.site) } },
  {
    key: { text: 'Country' },
    value: { text: toDisplayValue(toDecide.site.destinationCountry) }
  },
  {
    key: { text: 'Packaging waste category' },
    value: { text: toDisplayValue(toDecide.site.packagingWasteCategory) }
  },
  ...(toDecide.needsPerson
    ? [
        {
          key: { text: 'Why it needs a person' },
          value: { text: whyText(toDecide) }
        }
      ]
    : [])
]

/**
 * What choosing a candidate does to its ORS ID. A candidate has the same ORS
 * ID as the 2026 site if any of its applications carries it, as on the
 * matching page.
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
const pairingText = (site, { pairing }) => {
  if (pairing === null || pairing.by === 'decision') {
    return pairing?.site === site ? 'Chosen for this 2026 site' : null
  }
  return pairing.site === site
    ? 'Paired with this 2026 site now'
    : `Already paired with 2026 site ${orsIdText(pairing.site.orsId)}, ${siteText(pairing.site)}`
}

/**
 * @param {Candidate} candidate
 * @param {SiteMatchDecision} decision
 */
const isChosenBefore = (candidate, decision) =>
  decision.counterpart.some((seen) =>
    candidate.site.applications.some((application) =>
      isCopyNamed(application, seen)
    )
  )

/**
 * The fields of a candidate's copies that changed since a stale decision
 * chose them.
 *
 * @param {Candidate} candidate
 * @param {StaleDecision | null} stale
 */
const changedFieldsOf = (candidate, stale) =>
  (stale?.changes.copies ?? [])
    .filter(({ seen }) =>
      candidate.site.applications.some((application) =>
        isCopyNamed(application, seen)
      )
    )
    .flatMap(({ changed }) => changed)

/**
 * @param {SiteToDecide} toDecide
 * @param {StaleDecision | null} stale
 * @returns {(candidate: Candidate) => CandidateView}
 */
const candidateView =
  ({ site }, stale) =>
  (candidate) => {
    const decidedFor = decidedForOtherSite(site, candidate)
    const changedFields = changedFieldsOf(candidate, stale)
    return {
      name: toDisplayValue(candidate.site.overseasReprocessorName),
      orsId: orsIdText(candidate.site.orsId),
      applications: applicationsText(candidate.site),
      shares: candidate.reason
        ? nearMatchReasonText(candidate.reason, [site, candidate.site])
        : 'nothing that pairs sites',
      pairing: pairingText(site, candidate),
      decidedFor: decidedFor
        ? {
            text: `Decided for 2026 site ${orsIdText(decidedFor.orsId)}, ${siteText(decidedFor)}`,
            href: addressOfSite(decidedFor)
          }
        : null,
      differencesHtml: candidate.differences.length
        ? siteDifferencesHtml([site, candidate.site], candidate.differences)
        : null,
      consequence: consequenceText(site, candidate),
      unpairs:
        candidate.pairing?.by === 'rules' && candidate.pairing.site !== site
          ? `Unpairs 2026 site ${orsIdText(candidate.pairing.site.orsId)}`
          : null,
      chosenBefore: stale !== null && isChosenBefore(candidate, stale.decision),
      changedSince: changedFields.length
        ? `Changed since the decision: ${fieldsText(changedFields)}`
        : null,
      choice: decidedFor ? null : choiceOf(candidate.site.applications[0])
    }
  }

/**
 * The person's decision about the site, as the page shows it: one that has
 * gone stale says what changed since.
 *
 * @param {SiteToDecide} toDecide
 * @param {StaleDecision | null} stale
 */
const decisionView = ({ site, decision, candidates }, stale) => {
  if (!decision) {
    return null
  }
  const contestedBy = [
    ...new Set(
      candidates
        .filter((candidate) => isChosenBefore(candidate, decision))
        .flatMap(({ chosenBy }) => chosenBy)
        .filter((chooser) => chooser !== site)
    )
  ]
  return {
    decided: decidedOnText(decision),
    changed: stale
      ? `Since then, ${whatChangedText(stale.changes, contestedBy)}. Check it again.`
      : null
  }
}

/**
 * @param {DecideQueue} read
 * @param {SiteToDecide} toDecide
 * @param {{ error: string, reason: string }} [failure] - why a decision was not recorded, and the reason the person gave
 */
const siteView = (read, toDecide, failure) => {
  const { site, decision, checks } = toDecide
  /** @type {StaleDecision | null} */
  const stale =
    decision && checks.includes('decisionOutOfDate')
      ? {
          decision,
          changes: changesSinceDecision(
            decision,
            site,
            read.registrationServiceRows
          )
        }
      : null
  return {
    error: failure?.error,
    reason: failure?.reason,
    siteHeading: `Registration ${site.registrationNumber}, 2026 ORS ID ${site.orsId}`,
    siteName: toDisplayValue(site.overseasReprocessorName),
    siteDetails: detailsRows(toDecide),
    stillToDecide: `${read.queue.length} ${read.queue.length === 1 ? 'site still needs' : 'sites still need'} a person.`,
    decision: decisionView(toDecide, stale),
    candidates: toDecide.candidates.map(candidateView(toDecide, stale)),
    noneChoice,
    postUrl: addressOfSite(site),
    skipUrl: nextAddress(read.queue, toDecide)
  }
}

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
    error: readFailureMessage(error)
  })
}

/**
 * Why a choice cannot be recorded, if it cannot.
 *
 * @param {SiteToDecide} toDecide
 * @param {string} choice
 * @param {Candidate | undefined} chosen
 */
const refusalOf = (toDecide, choice, chosen) => {
  if (choice === noneChoice) {
    return null
  }
  if (!chosen) {
    return choiceChangedMessage
  }
  return decidedForOtherSite(toDecide.site, chosen)
    ? choiceDecidedElsewhereMessage
    : null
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
      const toDecide = findSite(read.sites, request.params)
      return toDecide
        ? h.view(view, {
            pageTitle: request.route.settings.app?.pageTitle,
            ...siteView(read, toDecide)
          })
        : h.redirect(orsUploadRoutes.decide)
    } catch (error) {
      return readFailure(h, request, error)
    }
  }
}

export const orsDecideSitePostController = {
  /**
   * @param {HapiRequest & { params: SiteParams, payload: DecisionForm }} request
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
    const toDecide = findSite(read.sites, request.params)
    if (!toDecide) {
      return h.redirect(orsUploadRoutes.decide)
    }
    const { choice, reason } = request.payload
    const chosen = toDecide.candidates.find((candidate) =>
      isChosen(candidate, choice)
    )
    const refusal = refusalOf(toDecide, choice, chosen)
    if (refusal) {
      return h.view(view, {
        pageTitle,
        ...siteView(read, toDecide, { error: refusal, reason })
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
        toDecide.decision !== undefined
      )
    } catch (error) {
      logger.error({
        err: error,
        message: 'Failed to record an overseas site match decision'
      })
      return h.view(view, {
        pageTitle,
        ...siteView(read, toDecide, { error: notRecordedMessage, reason })
      })
    }
    return h.redirect(await addressAfterDecision(request, read.queue, toDecide))
  }
}
