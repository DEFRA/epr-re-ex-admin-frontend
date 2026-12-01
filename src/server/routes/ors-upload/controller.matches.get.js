import escape from 'lodash/escape.js'

import { fetchJsonFromBackend } from '#server/common/helpers/fetch-json-from-backend.js'
import { isNil } from '#server/common/helpers/is-nil.js'
import { createLogger } from '#server/common/helpers/logging/logger.js'
import { toDisplayValue } from '#server/common/helpers/overseas-site-display.js'
import {
  defaultReportYear,
  reportUrlForYear,
  reportYears
} from '#server/common/helpers/report-year.js'
import { orsUploadRoutes } from './constants.js'
import {
  registrationServiceErrorMessages,
  registrationServiceSitesPath
} from './controller.registration-service-download.js'
import { buildBackendPath } from './helpers.js'
import { matchOverseasSites } from './overseas-site-matching.js'

/**
 * @import { Boom } from '@hapi/boom'
 * @import { ResponseToolkit } from '@hapi/hapi'
 * @import { HapiRequest } from '#server/common/hapi-types.js'
 * @import { OverseasSiteRow } from './overseas-sites-csv.js'
 * @import { RegistrationServiceSiteRow } from './controller.registration-service-download.js'
 * @import { Difference, NearMatch, NearMatchReason, OverseasSiteMatches, RegistrationServiceSite, NumberReturn, Renumbering, SiteApplication, SitePair } from './overseas-site-matching.js'
 */

const logger = createLogger()

const defaultErrorMessage =
  'There was a problem matching the overseas reprocessing sites. Please try again.'

/** A failure reading the registration service's sites, told to the admin as its message. */
class RegistrationServiceError extends Error {}

/**
 * @param {HapiRequest} request
 * @returns {Promise<{ rows: RegistrationServiceSiteRow[] }>}
 */
const fetchRegistrationServiceSites = (request) =>
  fetchJsonFromBackend(request, registrationServiceSitesPath).catch(
    /** @param {Boom} cause - fetchJsonFromBackend fails only with a Boom */
    (cause) => {
      throw new RegistrationServiceError(
        registrationServiceErrorMessages[cause.output.statusCode] ??
          defaultErrorMessage,
        { cause }
      )
    }
  )

/** @type {Record<NearMatchReason, string>} */
const nearMatchReasons = {
  noConflictingDetails: 'no conflicting details',
  noConflictingDetailsUnderFormerName:
    'no conflicting details under a former name',
  sameName: 'same name',
  sameFormerName: 'same former name',
  sameAddressLine1: 'same address line 1',
  sameOrsId: 'same ORS ID'
}

/** @type {Record<Exclude<Difference, 'formerNameOnly'>, string>} */
const differenceLabels = {
  overseasReprocessorName: 'name',
  destinationCountry: 'country',
  addressLine1: 'address line 1',
  addressLine2: 'address line 2',
  cityOrTown: 'town',
  stateProvinceOrRegion: 'region',
  postcode: 'postcode',
  packagingWasteCategory: 'packaging waste category'
}

/** @param {string | null | undefined} orsId */
const orsIdText = (orsId) => orsId ?? 'None'

/** @param {Pick<OverseasSiteRow, 'overseasReprocessorName' | 'addressLine1'>} site */
const siteText = (site) =>
  `${toDisplayValue(site.overseasReprocessorName)}, ${toDisplayValue(site.addressLine1)}`

/**
 * A value exactly as a service holds it, so a reader can see a difference in
 * case, spacing or punctuation.
 *
 * @param {string | null | undefined} value
 */
const heldValueText = (value) => (isNil(value) ? 'blank' : `"${value}"`)

/**
 * The two sites of a comparison, re-ex's first.
 * @typedef {[reEx: OverseasSiteRow, registrationService: OverseasSiteRow]} ComparedSites
 */

/**
 * @param {ComparedSites} sites
 * @param {keyof typeof differenceLabels} field
 */
const heldValuesText = ([reEx, registrationService], field) =>
  `${differenceLabels[field]} (${heldValueText(reEx[field])} / ${heldValueText(registrationService[field])})`

/**
 * @param {ComparedSites} sites
 * @param {Difference} difference
 */
const differenceText = (sites, difference) =>
  difference === 'formerNameOnly'
    ? `former name only, with no agreeing ${heldValuesText(sites, 'addressLine1')} or ${heldValuesText(sites, 'cityOrTown')}`
    : heldValuesText(sites, difference)

/**
 * @param {NearMatch} nearMatch
 * @param {ComparedSites} sites
 */
const nearMatchText = (nearMatch, sites) => {
  const candidate = `Check: ORS ID ${orsIdText(nearMatch.site.orsId)}, ${siteText(nearMatch.site)} (${nearMatchReasons[nearMatch.reason]})`
  return nearMatch.differences.length
    ? `${candidate}. Differs: ${nearMatch.differences.map((difference) => differenceText(sites, difference)).join(', ')}`
    : candidate
}

/**
 * One line for each candidate, saying what stops it pairing.
 *
 * @param {NearMatch[]} nearMatches
 * @param {(candidate: OverseasSiteRow) => ComparedSites} sitesWith
 */
const nearMatchesCell = (nearMatches, sitesWith) =>
  nearMatches.length
    ? {
        html: `<ul class="govuk-list">${nearMatches
          .map(
            (nearMatch) =>
              `<li>${escape(nearMatchText(nearMatch, sitesWith(nearMatch.site)))}</li>`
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
const candidatesText = ({
  severalCandidates,
  registrationService,
  formerName
}) => {
  const checks = [
    ...(severalCandidates ? ['several candidates'] : []),
    ...(registrationService.severalNumbers ? ['several ORS IDs'] : []),
    ...(formerName ? ['former name'] : [])
  ]
  return checks.length ? `Check: ${checks.join(', ')}` : '-'
}

/** @param {RegistrationServiceSite} site */
const registrationServiceOrsIdText = ({ orsId, severalNumbers }) => {
  if (orsId === null) {
    return 'Check: None'
  }
  return severalNumbers ? `Check: ${orsId} (several ORS IDs)` : orsId
}

/** @param {SiteApplication} application */
const applicationText = ({ year, applicationStatus, orsId, selected }) =>
  `${year} ${applicationStatus}, ORS ID ${orsIdText(orsId)}${selected ? '' : ' (deselected)'}`

/** @param {RegistrationServiceSite} site */
const applicationsText = (site) =>
  site.applications.map(applicationText).join('; ')

/** @param {OverseasSiteMatches['sameNumber']} pairs */
const sameNumberGroup = (pairs) => ({
  id: 'same-number',
  emptyText: 'No sites match with the same ORS ID.',
  showText: 'Show the sites matched with the same ORS ID',
  head: [
    ...registrationHead,
    { text: 'ORS ID' },
    ...siteHead,
    applicationsHead,
    candidatesHead
  ],
  rows: pairs.map((pair) => [
    ...registrationCells(pair.reEx),
    ...cells([pair.reEx.orsId]),
    ...siteCells(pair.reEx),
    { text: applicationsText(pair.registrationService) },
    { text: candidatesText(pair) }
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

/** @param {OverseasSiteMatches['differentNumber']} pairs */
const differentNumberGroup = (pairs) => ({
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
    candidatesHead
  ],
  rows: pairs.map((pair) => [
    ...registrationCells(pair.reEx),
    ...cells([pair.reEx.orsId, orsIdText(pair.registrationService.orsId)]),
    ...siteCells(pair.reEx),
    { text: applicationsText(pair.registrationService) },
    { text: numberReturnText(pair) },
    { text: candidatesText(pair) }
  ])
})

/** @param {OverseasSiteMatches['reExOnly']} sites */
const reExOnlyGroup = (sites) => ({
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
    { text: 'ORS ID also held by' }
  ],
  rows: sites.map(({ site, nearMatches, numberAlsoHeldBy }) => [
    ...registrationCells(site),
    ...cells([site.orsId]),
    ...siteCells(site),
    nearMatchesCell(nearMatches, (candidate) => [site, candidate]),
    {
      text: numberAlsoHeldByText(
        site.orsId,
        numberAlsoHeldBy ? [numberAlsoHeldBy] : []
      )
    }
  ])
})

/** @param {OverseasSiteMatches['registrationServiceOnly']} sites */
const registrationServiceOnlyGroup = (sites) => ({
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
    nearMatchesCell(nearMatches, (candidate) => [candidate, site]),
    { text: numberNeededByText(numberNeededBy) },
    { text: numberAlsoHeldByText(site.orsId, numberAlsoHeldBy) }
  ])
})

/** @param {OverseasSiteMatches} matches */
const toGroups = (matches) => ({
  sameNumber: sameNumberGroup(matches.sameNumber),
  differentNumber: differentNumberGroup(matches.differentNumber),
  reExOnly: reExOnlyGroup(matches.reExOnly),
  registrationServiceOnly: registrationServiceOnlyGroup(
    matches.registrationServiceOnly
  )
})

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
          reportUrlForYear(orsUploadRoutes.matches, defaultReportYear(years))
        )
      }

      /** @type {[{ rows: OverseasSiteRow[] }, { rows: RegistrationServiceSiteRow[] }]} */
      const [reEx, registrationService] = await Promise.all([
        fetchJsonFromBackend(request, buildBackendPath({ year, all: true })),
        fetchRegistrationServiceSites(request)
      ])

      return h.view('routes/ors-upload/matches', {
        pageTitle,
        year,
        groups: toGroups(
          matchOverseasSites(reEx.rows, registrationService.rows)
        )
      })
    } catch (error) {
      logger.error({
        err: error,
        message: 'Failed to match the overseas reprocessing sites'
      })

      return h.view('routes/ors-upload/matches', {
        pageTitle,
        error:
          error instanceof RegistrationServiceError
            ? error.message
            : defaultErrorMessage
      })
    }
  }
}
