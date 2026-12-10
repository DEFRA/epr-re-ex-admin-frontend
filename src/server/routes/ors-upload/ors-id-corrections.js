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
 * A registration whose ORS ID changes were sent to the registration service,
 * as epr-backend records it. A pending correction's outcome is not known,
 * because the registration service did not answer, and sending the same
 * changes again finds it out. A corrected one is as the registration service
 * answered.
 * @typedef {{
 *   organisationNumber: string,
 *   registrationNumber: string,
 *   status: 'pending' | 'corrected',
 *   changes: RecordedChange[],
 *   correctedBy: Person,
 *   correctedAt: string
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
 * Every registration whose changes have been sent to the registration
 * service.
 *
 * @param {HapiRequest} request
 * @returns {Promise<Correction[]>}
 */
export const fetchCorrections = async (request) => {
  /** @type {{ data: { attributes: Correction }[] }} */
  const { data } = await fetchJsonFromBackend(request, correctionsPath, {
    headers: { Accept: jsonApiMediaType }
  })
  return data.map(({ attributes }) => attributes)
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
 * Has the registration service apply a registration's changes, which
 * epr-backend records.
 *
 * @param {HapiRequest} request
 * @param {RegistrationToCorrect} registration
 * @returns {Promise<void>}
 */
export const applyCorrection = async (request, registration) => {
  await fetchJsonFromBackend(
    request,
    correctionsPath,
    writeOf('orsIdCorrections', correctionOfRegistration(registration))
  )
}

/**
 * Sends a pending correction's changes again, which finds out what the
 * registration service did with them, or has it apply them now.
 *
 * @param {HapiRequest} request
 * @param {Correction} correction
 * @returns {Promise<void>}
 */
export const sendCorrectionAgain = async (request, correction) => {
  await fetchJsonFromBackend(
    request,
    correctionsPath,
    writeOf('orsIdCorrections', correction)
  )
}
