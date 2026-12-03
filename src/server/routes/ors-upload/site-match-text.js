import { formatDate } from '#config/nunjucks/filters/format-date.js'
import { toDisplayValue } from '#server/common/helpers/overseas-site-display.js'

/**
 * @import { InvestigationFlag } from './site-match-decisions.js'
 * @import { OverseasSiteRow } from './overseas-sites-csv.js'
 * @import { ComparedSites } from './site-differences.js'
 * @import { RegistrationServiceSite, SiteApplication } from './overseas-site-matching.js'
 * @import { NearMatchReason } from './site-comparison.js'
 * @import { SiteMatchDecision } from './site-match-decisions.js'
 * @import { Check } from './site-decision-queue.js'
 */

/** @type {Record<Exclude<NearMatchReason, 'sameOrsId'>, string>} */
const nearMatchReasons = {
  noConflictingDetails: 'no conflicting details',
  noConflictingDetailsUnderFormerName:
    'no conflicting details under a former name',
  sameName: 'same name',
  sameFormerName: 'same former name',
  sameAddressLine1: 'same address line 1'
}

/** @param {string | null | undefined} orsId */
export const orsIdText = (orsId) => orsId ?? 'None'

/** @param {InvestigationFlag} flag */
export const flaggedText = ({ decidedBy, decidedAt, reason }) =>
  [
    `Flagged for investigation by ${decidedBy.name ?? decidedBy.email} on ${formatDate(decidedAt, 'd MMMM yyyy')}`,
    reason
  ]
    .filter(Boolean)
    .join(': ')

/** @param {Pick<OverseasSiteRow, 'overseasReprocessorName' | 'addressLine1'>} site */
export const siteText = (site) =>
  `${toDisplayValue(site.overseasReprocessorName)}, ${toDisplayValue(site.addressLine1)}`

/**
 * What two sites share. The re-ex site holds one ORS ID, so it is the one the
 * two sites share.
 *
 * @param {NearMatchReason} reason
 * @param {ComparedSites} sites
 */
export const nearMatchReasonText = (reason, [reEx]) =>
  reason === 'sameOrsId'
    ? `has held ORS ID ${orsIdText(reEx.orsId)}`
    : nearMatchReasons[reason]

/** @param {SiteMatchDecision} decision */
export const decidedText = ({ decidedBy, reason }) =>
  [`Decided by ${decidedBy.name ?? decidedBy.email}`, reason]
    .filter(Boolean)
    .join(': ')

/** @type {Record<Check, string>} */
export const checkTexts = {
  severalCandidates: 'several candidates',
  severalOrsIds: 'several ORS IDs',
  formerName: 'former name'
}

/** @param {Check[]} checks */
export const checksText = (checks) =>
  `Check: ${checks.map((check) => checkTexts[check]).join(', ')}`

/** @param {SiteApplication} application */
const applicationText = ({ year, applicationStatus, orsId, selected }) =>
  `${year} ${applicationStatus}, ORS ID ${orsIdText(orsId)}${selected ? '' : ' (deselected)'}`

/** @param {RegistrationServiceSite} site */
export const applicationsText = (site) =>
  site.applications.map(applicationText).join('; ')
