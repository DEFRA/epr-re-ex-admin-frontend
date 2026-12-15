import { createHash } from 'node:crypto'

import { fetchJsonFromBackend } from '#server/common/helpers/fetch-json-from-backend.js'
import { chosenCopyOf } from './site-match-decisions.js'

/**
 * @import { HapiRequest } from '#server/common/hapi-types.js'
 * @import { OrsIdChange } from './ors-id-changes.js'
 * @import { ChosenCopy } from './site-match-decisions.js'
 */

/**
 * One registration's ORS ID changes, which the registration service applies
 * in one call.
 * @typedef {{
 *   organisationNumber: string,
 *   registrationNumber: string,
 *   changes: OrsIdChange[]
 * }} RegistrationToCorrect
 */

/** @typedef {{ id: string, email: string, name?: string }} Person */

/**
 * A change as epr-backend takes it, naming the copy as a decision does, with
 * the ORS ID the copy has now and the one it is to have.
 * @typedef {{
 *   copy: ChosenCopy,
 *   currentOrsId: string | null,
 *   newOrsId: string | null
 * }} CorrectionChange
 */

/**
 * A change as epr-backend records it. It records a change only to a copy with
 * an ORS ID.
 * @typedef {Omit<CorrectionChange, 'currentOrsId'> & { currentOrsId: string }} RecordedChange
 */

/**
 * What applying its registration's changes did to one 2026 site, as
 * epr-backend records it on the site: the request that sent them, the moves
 * of the site's copies, and who sent them and when. A pending application's
 * outcome is not known, because the registration service did not answer. A
 * refused one changed nothing.
 * @typedef {{
 *   status: 'pending' | 'applied' | 'refused',
 *   requestId: string,
 *   moves: { copy: ChosenCopy, from: string, to: string | null }[],
 *   appliedBy: Person,
 *   appliedAt: string
 * }} Application
 */

/**
 * A 2026 site whose registration's changes were sent, as the overseas site
 * match decisions list gives it.
 * @typedef {{
 *   organisationNumber: string,
 *   registrationNumber: string,
 *   orsId: string,
 *   application: Application
 * }} AppliedSite
 */

/**
 * A registration whose ORS ID changes were sent to the registration service
 * in its latest request that was not refused. A pending correction's outcome
 * is not known, and sending the same changes again finds it out. An applied
 * one is as the registration service answered.
 * @typedef {{
 *   organisationNumber: string,
 *   registrationNumber: string,
 *   status: 'pending' | 'applied',
 *   changes: RecordedChange[],
 *   appliedBy: Person,
 *   appliedAt: string
 * }} Correction
 */

/**
 * What the registration service says it would do with one ORS ID, and the
 * years whose copies it would change. An outcome of `unchanged` changes
 * nothing.
 * @typedef {{
 *   from: string,
 *   to: string,
 *   outcome: string,
 *   years: number[]
 * }} PairOutcome
 */

/**
 * A problem the registration service finds on a site the changes do not
 * touch, which does not stop them.
 * @typedef {{ code: string, detail?: string, orsIds?: string[] }} Warning
 */

/**
 * What the registration service says a registration's changes would do.
 * @typedef {{ pairs: PairOutcome[], warnings: Warning[] }} CorrectionPreview
 */

/**
 * An application whose sites the registration service changed.
 * @typedef {{
 *   year: number,
 *   applicationReference?: string,
 *   accreditationNumber?: string
 * }} ChangedApplication
 */

/**
 * What the registration service says it did beyond each site's record, which
 * epr-backend does not keep.
 * @typedef {{ warnings: Warning[], applications: ChangedApplication[] }} AppliedAnswer
 */

const correctionsPath = '/ors-id-corrections'

const previewsPath = '/ors-id-correction-previews'

const jsonApiMediaType = 'application/vnd.api+json'

/** @typedef {'orsIdCorrections' | 'orsIdCorrectionPreviews'} CorrectionType */

/**
 * Gathers the changes by registration, keeping the order they come in.
 *
 * @param {OrsIdChange[]} changes
 * @returns {RegistrationToCorrect[]}
 */
export const registrationsToCorrect = (changes) => {
  /** @type {Map<string, RegistrationToCorrect>} */
  const registrations = new Map()
  for (const change of changes) {
    const { organisationNumber, registrationNumber } = change
    const registration = registrations.get(registrationNumber) ?? {
      organisationNumber,
      registrationNumber,
      changes: []
    }
    registration.changes.push(change)
    registrations.set(registrationNumber, registration)
  }
  return [...registrations.values()]
}

/**
 * @param {OrsIdChange} change
 * @returns {CorrectionChange}
 */
const correctionChangeOf = (change) => ({
  copy: chosenCopyOf(change),
  currentOrsId: change.currentOrsId,
  newOrsId: change.newOrsId
})

/**
 * A fingerprint of the changes epr-backend would be sent for a registration,
 * which differs whenever they do.
 *
 * @param {RegistrationToCorrect} registration
 */
export const fingerprintOf = ({ changes }) =>
  createHash('sha256')
    .update(JSON.stringify(changes.map(correctionChangeOf)))
    .digest('hex')

/**
 * A registration's changes as epr-backend takes them.
 * @typedef {{
 *   organisationNumber: string,
 *   registrationNumber: string,
 *   changes: CorrectionChange[]
 * }} CorrectionToSend
 */

/**
 * @param {CorrectionType} type
 * @param {CorrectionToSend} correction
 */
const writeOf = (
  type,
  { organisationNumber, registrationNumber, changes }
) => ({
  method: 'POST',
  headers: { 'Content-Type': jsonApiMediaType, Accept: jsonApiMediaType },
  body: JSON.stringify({
    data: {
      type,
      attributes: { organisationNumber, registrationNumber, changes }
    }
  })
})

/**
 * @param {RegistrationToCorrect} registration
 * @returns {CorrectionToSend}
 */
const correctionOfRegistration = ({
  organisationNumber,
  registrationNumber,
  changes
}) => ({
  organisationNumber,
  registrationNumber,
  changes: changes.map(correctionChangeOf)
})

/**
 * The registration's latest request that was not refused, and its sites.
 *
 * @param {AppliedSite[]} sites - one registration's sites
 */
const latestRequestOf = (sites) => {
  const sent = sites.filter(
    ({ application }) => application.status !== 'refused'
  )
  const [latest] = sent
    .map(({ application }) => application)
    .sort((a, b) => b.appliedAt.localeCompare(a.appliedAt))
  return latest
    ? sent.filter(
        ({ application }) => application.requestId === latest.requestId
      )
    : []
}

/**
 * @param {AppliedSite[]} sites - the sites one request moved
 * @returns {Correction}
 */
const correctionOfSites = (sites) => {
  const [{ organisationNumber, registrationNumber, application }] = sites
  return {
    organisationNumber,
    registrationNumber,
    status: sites.some((site) => site.application.status === 'pending')
      ? 'pending'
      : 'applied',
    changes: sites.flatMap((site) =>
      site.application.moves.map(({ copy, from, to }) => ({
        copy,
        currentOrsId: from,
        newOrsId: to
      }))
    ),
    appliedBy: application.appliedBy,
    appliedAt: application.appliedAt
  }
}

/**
 * Each registration whose changes have been sent to the registration service,
 * from what epr-backend records on its sites.
 *
 * @param {AppliedSite[]} sites
 * @returns {Correction[]}
 */
export const correctionsOf = (sites) => {
  /** @type {Map<string, AppliedSite[]>} */
  const byRegistration = new Map()
  for (const site of sites) {
    byRegistration.set(site.registrationNumber, [
      ...(byRegistration.get(site.registrationNumber) ?? []),
      site
    ])
  }
  return [...byRegistration.values()]
    .map(latestRequestOf)
    .filter((latest) => latest.length > 0)
    .map(correctionOfSites)
}

/**
 * Asks the registration service what a registration's changes would do,
 * changing nothing.
 *
 * @param {HapiRequest} request
 * @param {RegistrationToCorrect} registration
 * @returns {Promise<CorrectionPreview>}
 */
export const previewCorrection = async (request, registration) => {
  /** @type {{ data: { attributes: { result: CorrectionPreview } } }} */
  const { data } = await fetchJsonFromBackend(
    request,
    previewsPath,
    writeOf('orsIdCorrectionPreviews', correctionOfRegistration(registration))
  )
  const { pairs, warnings } = data.attributes.result
  return { pairs, warnings }
}

/**
 * Sends the changes to epr-backend, which has the registration service apply
 * them and records on each site what that did.
 *
 * @param {HapiRequest} request
 * @param {CorrectionToSend} correction
 * @returns {Promise<AppliedAnswer>}
 */
const sendCorrection = async (request, correction) => {
  /** @type {{ meta: AppliedAnswer }} */
  const { meta } = await fetchJsonFromBackend(
    request,
    correctionsPath,
    writeOf('orsIdCorrections', correction)
  )
  return { warnings: meta.warnings, applications: meta.applications }
}

/**
 * Has the registration service apply a registration's changes.
 *
 * @param {HapiRequest} request
 * @param {RegistrationToCorrect} registration
 */
export const applyCorrection = (request, registration) =>
  sendCorrection(request, correctionOfRegistration(registration))

/**
 * Sends a pending correction's changes again, which finds out what the
 * registration service did with them, or has it apply them now.
 *
 * @param {HapiRequest} request
 * @param {Correction} correction
 */
export const sendCorrectionAgain = (request, correction) =>
  sendCorrection(request, correction)
