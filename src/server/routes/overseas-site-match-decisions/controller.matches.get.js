import escapeHtml from 'lodash/escape.js'

import { createLogger } from '#server/common/helpers/logging/logger.js'
import { formatDateTime } from '#server/common/helpers/formatters.js'
import { toDisplayValue } from '#server/common/helpers/overseas-site-display.js'
import {
  defaultReportYear,
  reportUrlForYear,
  reportYears
} from '#server/common/helpers/report-year.js'
import { overseasSiteMatchRoutes } from './constants.js'
import { orsIdChangeList } from './ors-id-changes.js'
import { matchOverseasSites } from './kept-site-matches.js'
import {
  checksOfPair,
  decidableSitesOf,
  decideAddressOf
} from './site-decision-queue.js'
import { siteDifferencesHtml } from './site-differences.js'
import {
  applicationsText,
  checksText,
  decidedText,
  nearMatchReasonText,
  orsIdText,
  siteText
} from './site-match-text.js'
import { yearOfDecidedSites } from './site-match-decisions.js'
import {
  fetchSitesToMatch,
  isSentSinceRead,
  readFailureMessage
} from './sites-to-match.js'

/**
 * @import { ResponseToolkit } from '@hapi/hapi'
 * @import { HapiRequest } from '#server/common/hapi-types.js'
 * @import { OverseasSiteRow } from '#server/routes/ors-upload/overseas-sites-csv.js'
 * @import { ComparedSites } from './site-differences.js'
 * @import { NearMatch, OverseasSiteMatches, RegistrationServiceSite, NumberReturn, Renumbering, SitePair } from './overseas-site-matching.js'
 * @import { OrsIdChangeList } from './ors-id-changes.js'
 * @import { SiteToDecide } from './site-decision-queue.js'
 * @import { MissingCopy } from './site-match-decisions.js'
 * @import { SitesToMatch } from './sites-to-match.js'
 */

/** @typedef {{ text: string } | { html: string }} TableCell */

/**
 * The column that links each re-ex site to its page on "Decide overseas site
 * matches", which only the year of the decided sites has, and that page's
 * address for any re-ex site that has one.
 * @typedef {{
 *   head: { html: string }[],
 *   cells: (site: OverseasSiteRow) => TableCell[],
 *   addressOf: (site: OverseasSiteRow) => string | null
 * }} DecideColumn
 */

const logger = createLogger()

/** @type {DecideColumn} */
const noDecideColumn = { head: [], cells: () => [], addressOf: () => null }

/**
 * "Decide" for a site that needs a person, and "Change" for one a person
 * decided.
 *
 * @param {SiteToDecide} toDecide
 */
const decideActionText = ({ needsPerson, decision }) => {
  if (needsPerson) {
    return 'Decide'
  }
  return decision ? 'Change' : null
}

/**
 * @param {SiteToDecide | undefined} toDecide
 * @returns {TableCell}
 */
const decideCell = (toDecide) => {
  const action = toDecide ? decideActionText(toDecide) : null
  if (!toDecide || !action) {
    return { text: '' }
  }
  const { registrationNumber, orsId } = toDecide.site
  return {
    html: `<a href="${escapeHtml(decideAddressOf(toDecide.site))}" class="govuk-link">${action}<span class="govuk-visually-hidden"> ORS ID ${escapeHtml(String(orsId))} in registration ${escapeHtml(String(registrationNumber))}</span></a>`
  }
}

/**
 * @param {SiteToDecide[]} sites - every site a person can decide
 * @returns {DecideColumn}
 */
const decideColumn = (sites) => {
  const toDecideBySite = new Map(
    sites.map((toDecide) => [toDecide.site, toDecide])
  )
  return {
    head: [{ html: '<span class="govuk-visually-hidden">Action</span>' }],
    cells: (site) => [decideCell(toDecideBySite.get(site))],
    addressOf: (site) =>
      toDecideBySite.has(site) ? decideAddressOf(site) : null
  }
}

/**
 * @param {string} text
 * @param {string | null} address
 */
const linkedHtml = (text, address) =>
  address
    ? `<a href="${escapeHtml(address)}" class="govuk-link">${escapeHtml(text)}</a>`
    : escapeHtml(text)

/** @returns {null} */
const noAddress = () => null

/**
 * @param {NearMatch} nearMatch
 * @param {ComparedSites} sites
 * @param {DecideColumn['addressOf']} addressOf
 */
const nearMatchHtml = (
  { reason, site, pairedWith, differences },
  sites,
  addressOf
) =>
  `${[
    `Check: ${linkedHtml(`ORS ID ${orsIdText(site.orsId)}, ${siteText(site)}`, addressOf(site))} (${escapeHtml(nearMatchReasonText(reason, sites))})`,
    ...(pairedWith
      ? [
          escapeHtml(
            `Already paired with ORS ID ${orsIdText(pairedWith.orsId)}, ${siteText(pairedWith)}`
          )
        ]
      : [])
  ].join(
    '. '
  )}${differences.length ? siteDifferencesHtml(sites, differences) : ''}`

/**
 * One item for each candidate, saying what stops it pairing.
 *
 * @param {NearMatch[]} nearMatches
 * @param {(candidate: OverseasSiteRow) => ComparedSites} sitesWith
 * @param {DecideColumn['addressOf']} addressOf - a re-ex candidate's decide page
 */
const nearMatchesCell = (nearMatches, sitesWith, addressOf) =>
  nearMatches.length
    ? {
        html: `<ul class="govuk-list">${nearMatches
          .map(
            (nearMatch) =>
              `<li>${nearMatchHtml(nearMatch, sitesWith(nearMatch.site), addressOf)}</li>`
          )
          .join('')}</ul>`
      }
    : { text: '-' }

/** @param {(string | number | null | undefined)[]} values */
const cells = (values) =>
  values.map((value) => ({ text: toDisplayValue(value?.toString()) }))

/** @param {OverseasSiteRow} site */
const registrationCells = (site) => cells([site.orgId, site.registrationNumber])

/** @param {OverseasSiteRow} site */
const siteCells = (site) =>
  cells([
    site.overseasReprocessorName,
    site.destinationCountry,
    site.addressLine1
  ])

const registrationHead = [{ text: 'Org ID' }, { text: 'Registration Number' }]
const siteHead = [
  { text: 'Overseas reprocessor name' },
  { text: 'Destination country' },
  { text: 'Address line 1' }
]

const applicationsHead = { text: 'Applications' }

const candidatesHead = { text: 'Check' }

/** @param {SitePair} pair */
const candidatesText = (pair) => {
  const { decision } = pair
  const checks = checksOfPair(pair)
  const marks = [
    ...(decision ? [decidedText(decision)] : []),
    ...(checks.length ? [checksText(checks)] : [])
  ]
  return marks.length ? marks.join('. ') : '-'
}

/** @param {RegistrationServiceSite} site */
const registrationServiceOrsIdText = ({ orsId, severalNumbers }) => {
  if (orsId === null) {
    return 'Check: None'
  }
  return severalNumbers ? `Check: ${orsId} (several ORS IDs)` : orsId
}

/**
 * @param {OverseasSiteMatches['sameNumber']} pairs
 * @param {DecideColumn} decide
 */
const sameNumberGroup = (pairs, decide) => ({
  id: 'same-number',
  emptyText: 'No sites match with the same ORS ID.',
  showText: 'Show the sites matched with the same ORS ID',
  head: [
    ...registrationHead,
    { text: 'ORS ID' },
    ...siteHead,
    applicationsHead,
    candidatesHead,
    ...decide.head
  ],
  rows: pairs.map((pair) => [
    ...registrationCells(pair.reEx),
    ...cells([pair.reEx.orsId]),
    ...siteCells(pair.reEx),
    { text: applicationsText(pair.registrationService) },
    { text: candidatesText(pair) },
    ...decide.cells(pair.reEx)
  ])
})

/** @type {Record<Exclude<Renumbering, 'free'>, string>} */
const renumberingLabels = {
  clash: 'Clash',
  chain: 'Chain',
  swap: 'Swap',
  blocked: 'Blocked'
}

/** @param {NumberReturn} numberReturn */
const numberReturnText = (numberReturn) => {
  switch (numberReturn.renumbering) {
    case 'free':
      return '-'
    case 'clash':
      return `${renumberingLabels.clash}: ${siteText(numberReturn.holder)} (keeps it)`
    case 'blocked':
      return `${renumberingLabels.blocked}: ${siteText(numberReturn.keptBy)} keeps ${numberReturn.keptNumber}`
    default:
      return `${renumberingLabels[numberReturn.renumbering]}: ${siteText(numberReturn.holder)} (moves to ${numberReturn.holderMovesTo})`
  }
}

/** @param {OverseasSiteRow} site */
const needsNumberText = (site) => `${siteText(site)} (needs ${site.orsId})`

/** @param {OverseasSiteRow[]} reExSites */
const numberNeededByText = (reExSites) =>
  reExSites.length
    ? `${renumberingLabels.clash}: ${reExSites.map(needsNumberText).join('; ')}`
    : '-'

const sameSiteQuestion =
  'A different site, or the same site with differing details?'

/**
 * @param {string | null | undefined} orsId
 * @param {Pick<OverseasSiteRow, 'overseasReprocessorName' | 'addressLine1'>[]} otherSites
 */
const numberAlsoHeldByText = (orsId, otherSites) =>
  otherSites.length
    ? `Check: ORS ID ${orsIdText(orsId)} also held by ${otherSites.map(siteText).join('; ')}. ${sameSiteQuestion}`
    : '-'

/**
 * @param {string | null} orsId
 * @param {OverseasSiteRow[]} reExSites
 * @param {DecideColumn['addressOf']} addressOf
 * @returns {TableCell}
 */
const numberAlsoHeldInReExByCell = (orsId, reExSites, addressOf) =>
  reExSites.length
    ? {
        html: `${escapeHtml(`Check: ORS ID ${orsIdText(orsId)} also held by `)}${reExSites
          .map((site) => linkedHtml(siteText(site), addressOf(site)))
          .join('; ')}. ${escapeHtml(sameSiteQuestion)}`
      }
    : { text: '-' }

/**
 * @param {OverseasSiteMatches['differentNumber']} pairs
 * @param {DecideColumn} decide
 */
const differentNumberGroup = (pairs, decide) => ({
  id: 'different-number',
  emptyText: 'No sites match with a different ORS ID.',
  showText: 'Show the sites matched with a different ORS ID',
  head: [
    ...registrationHead,
    { text: 'Re-ex ORS ID' },
    { text: 'Registration service ORS ID' },
    ...siteHead,
    applicationsHead,
    { text: 'Re-ex ORS ID already held by' },
    candidatesHead,
    ...decide.head
  ],
  rows: pairs.map((pair) => [
    ...registrationCells(pair.reEx),
    ...cells([pair.reEx.orsId, orsIdText(pair.registrationService.orsId)]),
    ...siteCells(pair.reEx),
    { text: applicationsText(pair.registrationService) },
    { text: numberReturnText(pair) },
    { text: candidatesText(pair) },
    ...decide.cells(pair.reEx)
  ])
})

/**
 * @param {OverseasSiteMatches['reExOnly']} sites
 * @param {DecideColumn} decide
 */
const reExOnlyGroup = (sites, decide) => ({
  id: 're-ex-only',
  sharingNumber: sites.filter(({ numberAlsoHeldBy }) => numberAlsoHeldBy)
    .length,
  emptyText: 'Every re-ex site matches a registration service site.',
  showText: 'Show the re-ex sites with no match',
  head: [
    ...registrationHead,
    { text: 'ORS ID' },
    ...siteHead,
    { text: 'Compare with the registration service' },
    { text: 'ORS ID also held by' },
    ...decide.head
  ],
  rows: sites.map(({ site, nearMatches, numberAlsoHeldBy }) => [
    ...registrationCells(site),
    ...cells([site.orsId]),
    ...siteCells(site),
    nearMatchesCell(nearMatches, (candidate) => [site, candidate], noAddress),
    {
      text: numberAlsoHeldByText(
        site.orsId,
        numberAlsoHeldBy ? [numberAlsoHeldBy] : []
      )
    },
    ...decide.cells(site)
  ])
})

/**
 * @param {OverseasSiteMatches['noCounterpart']} sites
 * @param {DecideColumn} decide
 */
const noCounterpartGroup = (sites, decide) => ({
  id: 'no-counterpart',
  sharingNumber: sites.filter(({ numberAlsoHeldBy }) => numberAlsoHeldBy)
    .length,
  emptyText:
    'No re-ex site has been decided to have no registration service site.',
  showText: 'Show the re-ex sites decided to have no registration service site',
  head: [
    ...registrationHead,
    { text: 'ORS ID' },
    ...siteHead,
    { text: 'Decision' },
    { text: 'ORS ID also held by' },
    ...decide.head
  ],
  rows: sites.map(({ site, decision, numberAlsoHeldBy }) => [
    ...registrationCells(site),
    ...cells([site.orsId]),
    ...siteCells(site),
    { text: decidedText(decision) },
    {
      text: numberAlsoHeldByText(
        site.orsId,
        numberAlsoHeldBy ? [numberAlsoHeldBy] : []
      )
    },
    ...decide.cells(site)
  ])
})

/**
 * @param {OverseasSiteMatches['registrationServiceOnly']} sites
 * @param {DecideColumn} decide
 */
const registrationServiceOnlyGroup = (sites, decide) => ({
  id: 'registration-service-only',
  sharingNumber: sites.filter(({ numberAlsoHeldBy }) => numberAlsoHeldBy.length)
    .length,
  emptyText: 'Every registration service site matches a re-ex site.',
  showText: 'Show the registration service sites with no match',
  head: [
    ...registrationHead,
    { text: 'ORS ID' },
    ...siteHead,
    applicationsHead,
    { text: 'Compare with re-ex' },
    { text: 'ORS ID needed back by' },
    { text: 'ORS ID also held in re-ex by' }
  ],
  rows: sites.map(({ site, nearMatches, numberNeededBy, numberAlsoHeldBy }) => [
    ...registrationCells(site),
    { text: registrationServiceOrsIdText(site) },
    ...siteCells(site),
    { text: applicationsText(site) },
    nearMatchesCell(
      nearMatches,
      (candidate) => [candidate, site],
      decide.addressOf
    ),
    { text: numberNeededByText(numberNeededBy) },
    numberAlsoHeldInReExByCell(site.orsId, numberAlsoHeldBy, decide.addressOf)
  ])
})

/**
 * @param {OverseasSiteMatches} matches
 * @param {DecideColumn} decide
 */
const toGroups = (matches, decide) => ({
  sameNumber: sameNumberGroup(matches.sameNumber, decide),
  differentNumber: differentNumberGroup(matches.differentNumber, decide),
  reExOnly: reExOnlyGroup(matches.reExOnly, decide),
  noCounterpart: noCounterpartGroup(matches.noCounterpart, decide),
  registrationServiceOnly: registrationServiceOnlyGroup(
    matches.registrationServiceOnly,
    decide
  )
})

/** @param {MissingCopy} missingCopy */
const missingCopyText = ({ decision, copy }) =>
  [
    `Registration ${decision.registrationNumber}, ORS ID ${decision.orsId}: the chosen ${copy.year} site ${copy.siteId}`,
    ...(copy.applicationReference
      ? [`on application ${copy.applicationReference}`]
      : []),
    'no longer exists'
  ].join(' ')

/**
 * What the matching page says of the list of ORS ID changes: where to
 * download it and to apply it, or why it cannot be yet, with a link to decide each
 * site again whose decision chose a copy that no longer exists.
 * @typedef {{ ready: true, downloadUrl: string, applyUrl: string }
 *   | {
 *       ready: false,
 *       sitesNeedingAPerson: number,
 *       missingCopies: { text: string, href: string }[]
 *     }
 * } OrsIdChangesView
 */

/**
 * @param {OrsIdChangeList} list
 * @returns {OrsIdChangesView}
 */
const orsIdChangesView = (list) =>
  list.ready
    ? {
        ready: true,
        downloadUrl: overseasSiteMatchRoutes.orsIdChanges,
        applyUrl: overseasSiteMatchRoutes.apply
      }
    : {
        ready: false,
        sitesNeedingAPerson: list.sitesNeedingAPerson,
        missingCopies: list.missingCopies.map((missingCopy) => ({
          text: missingCopyText(missingCopy),
          href: decideAddressOf(missingCopy.decision)
        }))
      }

/**
 * Whether the list of ORS ID changes can be downloaded, and why not. Only the
 * year of the sites a person decides on has one.
 *
 * @param {string} year
 * @param {SitesToMatch} sites
 * @returns {OrsIdChangesView | null}
 */
const orsIdChangesOfYear = (year, sites) =>
  year === yearOfDecidedSites ? orsIdChangesView(orsIdChangeList(sites)) : null

/**
 * What the matching page says when its registration service sites were read
 * before the latest ORS ID changes were sent: when the sites were read, when the
 * changes were sent, and when the sites are read again.
 * @typedef {{ readAt: string, sentAt: string, refreshesAt: string }} ReadBeforeLatestSendView
 */

/**
 * @param {SitesToMatch} sites
 * @returns {ReadBeforeLatestSendView | null} null where no changes were sent
 *   since the read
 */
const readBeforeLatestSendOf = ({ registrationServiceRead, latestSentAt }) =>
  latestSentAt && isSentSinceRead(latestSentAt, registrationServiceRead)
    ? {
        readAt: formatDateTime(registrationServiceRead.startedAt.toISOString()),
        sentAt: formatDateTime(latestSentAt),
        refreshesAt: formatDateTime(
          registrationServiceRead.refreshesAt.toISOString()
        )
      }
    : null

export const orsMatchesGetController = {
  /**
   * @param {HapiRequest} request
   * @param {ResponseToolkit} h
   */
  async handler(request, h) {
    const pageTitle = request.route.settings.app?.pageTitle

    try {
      const { years, year } = await reportYears(request)
      if (year === undefined) {
        return h.redirect(
          reportUrlForYear(
            overseasSiteMatchRoutes.matches,
            defaultReportYear(years)
          )
        )
      }

      const sites = await fetchSitesToMatch(request, year)
      const { reExRows, registrationServiceRows, decisions } = sites
      const matches = matchOverseasSites(
        reExRows,
        registrationServiceRows,
        decisions
      )

      return h.view('routes/overseas-site-match-decisions/matches', {
        pageTitle,
        year,
        readBeforeLatestSend: readBeforeLatestSendOf(sites),
        orsIdChanges: orsIdChangesOfYear(year, sites),
        groups: toGroups(
          matches,
          year === yearOfDecidedSites
            ? decideColumn(decidableSitesOf(matches, decisions))
            : noDecideColumn
        )
      })
    } catch (error) {
      logger.error({
        err: error,
        message: 'Failed to match the overseas reprocessing sites'
      })

      return h.view('routes/overseas-site-match-decisions/matches', {
        pageTitle,
        error: readFailureMessage(error)
      })
    }
  }
}
