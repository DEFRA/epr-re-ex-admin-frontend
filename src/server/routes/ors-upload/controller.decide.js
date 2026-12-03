import { formatDate } from '#config/nunjucks/filters/format-date.js'
import { createLogger } from '#server/common/helpers/logging/logger.js'
import { toDisplayValue } from '#server/common/helpers/overseas-site-display.js'
import { orsUploadRoutes } from './constants.js'
import {
  clearSiteMatchDecision,
  recordSiteMatchDecision
} from './record-site-match-decision.js'
import { matchOverseasSitesTimed } from './kept-site-matches.js'
import { decidableSitesOf, decideAddressOf } from './site-decision-queue.js'
import { siteDifferencesHtml } from './site-differences.js'
import { coordinatesComparisonOf } from './site-map-link.js'
import { registrationOf, yearOfDecidedSites } from './site-match-decisions.js'
import {
  applicationsText,
  checksText,
  flaggedText,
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
 * @import { RegistrationServiceSite, SiteApplication } from './overseas-site-matching.js'
 * @import { Candidate, CandidateGroup } from './site-candidates.js'
 * @import { SiteToDecide } from './site-decision-queue.js'
 * @import { SiteMatchDecision } from './site-match-decisions.js'
 * @import { SitesToMatch } from './sites-to-match.js'
 * @import { MapLink } from './site-map-link.js'
 */

/**
 * The sites read for the page, every 2026 site a person can decide, and those
 * that need a person, in the order they are asked about.
 * @typedef {SitesToMatch & { sites: SiteToDecide[], queue: SiteToDecide[] }} DecideQueue
 */

/** @typedef {{ registrationNumber: string, orsId: string }} SiteParams */

/** @typedef {{ choice: string, reason: string }} DecisionForm */

/** @typedef {{ note: string }} FlagForm */

/**
 * Why a form on the page was refused, and what the person typed, to show
 * again.
 * @typedef {{ error: string, reason?: string, note?: string }} Failure
 */

/**
 * A candidate as the page shows it, with what choosing it undoes on other
 * 2026 sites.
 * @typedef {{
 *   name: string,
 *   orsId: string,
 *   applications: string,
 *   shares: string,
 *   pairing: string | null,
 *   differencesHtml: string | null,
 *   coordinates: { mapLink: MapLink, distance: string } | null,
 *   fullDetails: { text: string }[][],
 *   consequence: string,
 *   undoes: string[],
 *   choice: string
 * }} CandidateView
 */

const logger = createLogger()

const view = 'routes/ors-upload/decide'

const noneChoice = 'none'

const chosenText = 'Chosen for this 2026 site'

const notRecordedMessage = 'Your decision was not recorded. Please try again.'

const choiceChangedMessage =
  'The registration service site you chose has changed. Choose again.'

/**
 * @param {HapiRequest} request
 * @returns {Promise<DecideQueue>}
 */
const readQueue = async (request) => {
  const start = performance.now()
  const read = await fetchSitesToMatch(request, yearOfDecidedSites)
  const fetched = performance.now()
  const { matches, stats } = matchOverseasSitesTimed(
    read.reExRows,
    read.registrationServiceRows,
    read.decisions
  )
  const matched = performance.now()
  const sites = decidableSitesOf(matches, read.decisions, read.flags)
  const queued = performance.now()
  logger.info({
    message: [
      `Read the overseas sites to decide in ${Math.round(queued - start)}ms:`,
      `fetch ${Math.round(fetched - start)}ms,`,
      `matching ${Math.round(matched - fetched)}ms`,
      `(${stats.recomputed} of ${stats.registrations} registrations recomputed,`,
      `slowest ${stats.slowest.ms}ms with ${stats.slowest.reExRows} re-ex and ${stats.slowest.registrationServiceRows} registration service rows),`,
      `queue ${Math.round(queued - matched)}ms;`,
      `${read.reExRows.length} re-ex rows, ${read.registrationServiceRows.length} registration service rows, ${read.decisions.length} decisions`
    ].join(' ')
  })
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
  return next ? decideAddressOf(next.site) : orsUploadRoutes.decide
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
    const stillQueued = new Set(
      queueNow.map(({ site }) => decideAddressOf(site))
    )
    return nextAddress(queue, decided, (site) =>
      stillQueued.has(decideAddressOf(site))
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
 * The 2026 sites, other than this one, whose decisions chose the candidate.
 *
 * @param {OverseasSiteRow} site
 * @param {Candidate} candidate
 */
const decidedForOtherSites = (site, { chosenBy }) =>
  chosenBy.filter((chooser) => chooser !== site)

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

/** @param {SiteMatchDecision} decision */
const byOnText = ({ decidedBy, decidedAt }) =>
  `${decidedBy.name ?? decidedBy.email} on ${formatDate(decidedAt, 'd MMMM yyyy')}`

/** @param {SiteMatchDecision} decision */
const decidedOnText = (decision) =>
  [`Decided by ${byOnText(decision)}`, decision.reason]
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

/** @type {[keyof OverseasSiteRow, string][]} */
const fullDetailFields = [
  ['orsId', 'ORS ID'],
  ['overseasReprocessorName', 'Name'],
  ['addressLine1', 'Address line 1'],
  ['addressLine2', 'Address line 2'],
  ['cityOrTown', 'Town'],
  ['stateProvinceOrRegion', 'Region'],
  ['postcode', 'Postcode'],
  ['destinationCountry', 'Country'],
  ['packagingWasteCategory', 'Packaging waste category'],
  ['coordinates', 'Coordinates']
]

/**
 * Every field of the 2026 site beside the candidate's, as table rows.
 *
 * @param {OverseasSiteRow} site
 * @param {OverseasSiteRow} candidateSite
 */
const fullDetailsRows = (site, candidateSite) =>
  fullDetailFields.map(([field, label]) => [
    { text: label },
    { text: toDisplayValue(site[field]?.toString()) },
    { text: toDisplayValue(candidateSite[field]?.toString()) }
  ])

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
    return pairing?.site === site ? chosenText : null
  }
  return pairing.site === site
    ? 'Paired with this 2026 site now'
    : `Already paired with 2026 site ${orsIdText(pairing.site.orsId)}, ${siteText(pairing.site)}`
}

/** @param {OverseasSiteRow} site */
const otherSiteText = (site) =>
  `2026 site ${orsIdText(site.orsId)}, ${siteText(site)}`

/**
 * What choosing the candidate undoes: the rules' pairing with another 2026
 * site, and other 2026 sites' decisions.
 *
 * @param {OverseasSiteRow} site
 * @param {Candidate} candidate
 * @param {(chooser: OverseasSiteRow) => SiteMatchDecision} decisionOf
 */
const undoesText = (site, candidate, decisionOf) => [
  ...(candidate.pairing?.by === 'rules' && candidate.pairing.site !== site
    ? [`Unpairs auto-matched ${otherSiteText(candidate.pairing.site)}`]
    : []),
  ...decidedForOtherSites(site, candidate).map(
    (chooser) =>
      `Undoes decision by ${byOnText(decisionOf(chooser))} for ${otherSiteText(chooser)}`
  )
]

/**
 * @param {SiteToDecide} toDecide
 * @param {(chooser: OverseasSiteRow) => SiteMatchDecision} decisionOf
 * @returns {(candidate: Candidate) => CandidateView}
 */
const candidateView =
  ({ site }, decisionOf) =>
  (candidate) => ({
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
    coordinates: coordinatesComparisonOf(site, candidate.site),
    fullDetails: fullDetailsRows(site, candidate.site),
    consequence: consequenceText(site, candidate),
    undoes: undoesText(site, candidate, decisionOf),
    choice: choiceOf(candidate.site.applications[0])
  })

/**
 * The decision of each 2026 site that has one.
 *
 * @param {SiteToDecide[]} sites
 * @returns {(chooser: OverseasSiteRow) => SiteMatchDecision}
 */
const decisionLookup = (sites) => {
  const decisions = new Map(sites.map(({ site, decision }) => [site, decision]))
  return (chooser) => /** @type {SiteMatchDecision} */ (decisions.get(chooser))
}

/**
 * What the site is matched with now, and who matched it: the registration
 * service site it is paired with, or none when a person decided it has none.
 *
 * @param {SiteToDecide} toDecide
 */
const currentMatchView = ({ pairedWith, decision }) => {
  const matchedBy = decision
    ? decidedOnText(decision)
    : 'Matched by the matching rules'
  if (pairedWith) {
    return {
      heading: 'Currently matched with',
      rows: [
        {
          key: { text: 'Registration service site' },
          value: { text: toDisplayValue(pairedWith.overseasReprocessorName) }
        },
        { key: { text: 'Address' }, value: { text: addressText(pairedWith) } },
        {
          key: { text: 'ORS ID' },
          value: { text: orsIdText(pairedWith.orsId) }
        },
        {
          key: { text: 'Applications' },
          value: { text: applicationsText(pairedWith) }
        }
      ],
      matchedBy,
      canUnmatch: true
    }
  }
  return decision
    ? {
        heading: 'Currently matched with no registration service site',
        rows: [],
        matchedBy,
        canUnmatch: false
      }
    : null
}

/** @param {SiteToDecide[]} queue */
const stillToDecideText = (queue) => {
  const flagged = queue.filter(({ flag }) => flag).length
  return [
    `${queue.length} ${queue.length === 1 ? 'site still needs' : 'sites still need'} a person`,
    flagged ? ` (${flagged} flagged for investigation)` : '',
    '.'
  ].join('')
}

const hideTaken = 'taken'

/** @type {Record<CandidateGroup, string>} */
const groupHeadings = {
  sameName: 'Same name',
  sameOrsId: 'Same ID',
  closeTogether: 'Close together (within 5 km)',
  distanceUnknown: 'No coordinates'
}

/**
 * Whether the person chose to hide candidates already matched to another 2026
 * site.
 *
 * @param {HapiRequest} request
 */
const hidesTakenIn = (request) => request.query.hide === hideTaken

/**
 * An address on the page, keeping the person's choice to hide candidates.
 *
 * @param {string} address
 * @param {boolean} hidesTaken
 */
const keepingView = (address, hidesTaken) =>
  hidesTaken ? `${address}?hide=${hideTaken}` : address

/**
 * A candidate the matching rules have matched with another 2026 site.
 *
 * @param {OverseasSiteRow} site
 * @param {Candidate} candidate
 */
const isTakenByAnother = (site, { pairing }) =>
  pairing?.by === 'rules' && pairing.site !== site

/**
 * @param {DecideQueue} read
 * @param {SiteToDecide} toDecide
 * @param {Failure | undefined} failure - why a form was refused, and what the person typed
 * @param {boolean} hidesTaken - hide candidates matched with another 2026 site
 */
const siteView = (read, toDecide, failure, hidesTaken) => {
  const { site, decision, flag } = toDecide
  const address = decideAddressOf(site)
  const taken = toDecide.candidates.filter((candidate) =>
    isTakenByAnother(site, candidate)
  ).length
  const shown = hidesTaken
    ? toDecide.candidates.filter(
        (candidate) => !isTakenByAnother(site, candidate)
      )
    : toDecide.candidates
  const viewOf = candidateView(toDecide, decisionLookup(read.sites))
  return {
    error: failure?.error,
    errorHref: failure?.note === undefined ? '#candidates' : '#note',
    reason: failure?.reason,
    note: failure?.note,
    siteHeading: `Registration ${site.registrationNumber}, 2026 ORS ID ${site.orsId}`,
    siteName: toDisplayValue(site.overseasReprocessorName),
    siteDetails: detailsRows(toDecide),
    stillToDecide: stillToDecideText(read.queue),
    currentMatch: currentMatchView(toDecide),
    flagged: flag ? flaggedText(flag) : null,
    candidates: shown.map((candidate, index) => ({
      ...viewOf(candidate),
      groupHeading:
        candidate.group === shown[index - 1]?.group
          ? null
          : groupHeadings[candidate.group]
    })),
    takenToggle: taken
      ? {
          text: `${hidesTaken ? 'Show' : 'Hide'} candidates already matched to another 2026 site (${taken})`,
          href: keepingView(address, !hidesTaken)
        }
      : null,
    noneChoice,
    noneChosen: decision?.counterpart.length === 0 ? chosenText : null,
    postUrl: keepingView(address, hidesTaken),
    flagUrl: keepingView(`${address}/flag`, hidesTaken),
    clearFlagUrl: keepingView(`${address}/flag/clear`, hidesTaken),
    skipUrl: keepingView(nextAddress(read.queue, toDecide), hidesTaken)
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

export const orsDecideQueueGetController = {
  /**
   * @param {HapiRequest} request
   * @param {ResponseToolkit} h
   */
  async handler(request, h) {
    try {
      const { queue } = await readQueue(request)
      return queue.length
        ? h.redirect(
            keepingView(decideAddressOf(queue[0].site), hidesTakenIn(request))
          )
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
            ...siteView(read, toDecide, undefined, hidesTakenIn(request))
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
    const hidesTaken = hidesTakenIn(request)
    if (choice !== noneChoice && !chosen) {
      return h.view(view, {
        pageTitle,
        ...siteView(
          read,
          toDecide,
          { error: choiceChangedMessage, reason },
          hidesTaken
        )
      })
    }
    try {
      for (const chooser of chosen
        ? decidedForOtherSites(toDecide.site, chosen)
        : []) {
        await clearSiteMatchDecision(request, chooser)
      }
      await recordSiteMatchDecision(
        request,
        {
          site: toDecide.site,
          copies: chosen
            ? copiesOf(chosen.site, read.registrationServiceRows)
            : [],
          reason
        },
        hasRecord(toDecide)
      )
    } catch (error) {
      logger.error({
        err: error,
        message: 'Failed to record an overseas site match decision'
      })
      return h.view(view, {
        pageTitle,
        ...siteView(
          read,
          toDecide,
          { error: notRecordedMessage, reason },
          hidesTaken
        )
      })
    }
    return h.redirect(
      keepingView(
        await addressAfterDecision(request, read.queue, toDecide),
        hidesTaken
      )
    )
  }
}

/**
 * Whether the backend holds a decision or a flag for the site, which a new
 * one changes rather than creates.
 *
 * @param {SiteToDecide} toDecide
 */
const hasRecord = ({ decision, flag }) =>
  decision !== undefined || flag !== undefined

/**
 * Runs an action on the 2026 site the address names, once the sites are
 * read, or opens the queue when the address names no site.
 *
 * @param {HapiRequest & { params: SiteParams }} request
 * @param {ResponseToolkit} h
 * @param {(read: DecideQueue, toDecide: SiteToDecide) => Promise<unknown>} act
 */
const onSite = async (request, h, act) => {
  /** @type {DecideQueue} */
  let read
  try {
    read = await readQueue(request)
  } catch (error) {
    return readFailure(h, request, error)
  }
  const toDecide = findSite(read.sites, request.params)
  return toDecide ? act(read, toDecide) : h.redirect(orsUploadRoutes.decide)
}

/**
 * Shows the site again, saying why an action on it failed.
 *
 * @param {HapiRequest} request
 * @param {ResponseToolkit} h
 * @param {DecideQueue} read
 * @param {SiteToDecide} toDecide
 * @param {Failure} failure
 */
const siteFailure = (request, h, read, toDecide, failure) =>
  h.view(view, {
    pageTitle: request.route.settings.app?.pageTitle,
    ...siteView(read, toDecide, failure, hidesTakenIn(request))
  })

const notFlaggedMessage = 'The site was not flagged. Please try again.'

const flagNotClearedMessage = 'The flag was not cleared. Please try again.'

export const orsDecideFlagPostController = {
  /**
   * Flags the site for investigation, then opens the next site.
   *
   * @param {HapiRequest & { params: SiteParams, payload: FlagForm }} request
   * @param {ResponseToolkit} h
   */
  handler: (request, h) =>
    onSite(request, h, async (read, toDecide) => {
      const { note } = request.payload
      if (!toDecide.flag) {
        try {
          await recordSiteMatchDecision(
            request,
            { site: toDecide.site, copies: null, reason: note },
            hasRecord(toDecide)
          )
        } catch (error) {
          logger.error({
            err: error,
            message: 'Failed to flag an overseas site for investigation'
          })
          return siteFailure(request, h, read, toDecide, {
            error: notFlaggedMessage,
            note
          })
        }
      }
      return h.redirect(
        keepingView(nextAddress(read.queue, toDecide), hidesTakenIn(request))
      )
    })
}

export const orsDecideClearFlagPostController = {
  /**
   * Clears the site's flag, then shows the site again.
   *
   * @param {HapiRequest & { params: SiteParams }} request
   * @param {ResponseToolkit} h
   */
  handler: (request, h) =>
    onSite(request, h, async (read, toDecide) => {
      try {
        await clearSiteMatchDecision(request, toDecide.site)
      } catch (error) {
        logger.error({
          err: error,
          message: 'Failed to clear an overseas site investigation flag'
        })
        return siteFailure(request, h, read, toDecide, {
          error: flagNotClearedMessage
        })
      }
      return h.redirect(
        keepingView(decideAddressOf(toDecide.site), hidesTakenIn(request))
      )
    })
}
