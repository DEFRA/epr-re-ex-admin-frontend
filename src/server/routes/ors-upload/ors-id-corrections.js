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

/**
 * What became of one site, as the registration service says.
 * @typedef {{
 *   siteId: number,
 *   previousOrsId: string | null,
 *   orsId: string,
 *   outcome: string
 * }} SiteOutcome
 */

/** @typedef {{ id: string, email: string, name?: string }} Person */

/**
 * A change as epr-backend recorded it, with the ORS ID its copy had before.
 * @typedef {CorrectionChange & { previousOrsId: string | null }} RecordedChange
 */

/**
 * A registration whose ORS ID changes were sent to the registration service,
 * as epr-backend records it. A pending correction's outcome is not known: the
 * registration service did not answer. A corrected one is as the registration
 * service answered, and a confirmed one as a person found it once they checked.
 * @typedef {{
 *   organisationNumber: string,
 *   registrationNumber: string,
 *   status: 'pending' | 'corrected' | 'confirmed',
 *   changes: RecordedChange[],
 *   correctedBy: Person,
 *   correctedAt: string
 * }} Correction
 */

/**
 * What a completion did with a pending correction: confirmed it, or removed
 * it because the registration service holds none of its changes.
 * @typedef {'confirmed' | 'removed'} CompletionOutcome
 */

/**
 * What the registration service says a registration's changes would do.
 * `changed` is false when every site already has the ORS ID asked for.
 * @typedef {{ changed: boolean, sites: SiteOutcome[] }} CorrectionPreview
 */

const correctionsPath = '/ors-id-corrections'

const previewsPath = '/ors-id-correction-previews'

const jsonApiMediaType = 'application/vnd.api+json'

/**
 * A change as epr-backend takes it, naming the copy as a decision does.
 * @typedef {{ copy: ChosenCopy, newOrsId: string | null }} CorrectionChange
 */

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
 * @param {CorrectionType} type
 * @param {RegistrationToCorrect} registration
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
      attributes: {
        organisationNumber,
        registrationNumber,
        changes: changes.map(correctionChangeOf)
      }
    }
  })
})

/**
 * Every registration whose changes the registration service has applied.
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
  /** @type {{ data: { attributes: CorrectionPreview } }} */
  const { data } = await fetchJsonFromBackend(
    request,
    previewsPath,
    writeOf('orsIdCorrectionPreviews', registration)
  )
  return { changed: data.attributes.changed, sites: data.attributes.sites }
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
    writeOf('orsIdCorrections', registration)
  )
}

/**
 * Has epr-backend settle a pending correction by reading what the
 * registration service holds, which changes nothing there.
 *
 * @param {HapiRequest} request
 * @param {Pick<Correction, 'organisationNumber' | 'registrationNumber'>} correction
 * @returns {Promise<CompletionOutcome>}
 */
export const completeCorrection = async (
  request,
  { organisationNumber, registrationNumber }
) => {
  /** @type {{ data: { attributes: { outcome: CompletionOutcome } } }} */
  const { data } = await fetchJsonFromBackend(
    request,
    `/organisations/${encodeURIComponent(organisationNumber)}/registrations/${encodeURIComponent(registrationNumber)}/ors-id-correction/completions`,
    {
      method: 'POST',
      headers: { 'Content-Type': jsonApiMediaType, Accept: jsonApiMediaType },
      body: JSON.stringify({ data: { type: 'orsIdCorrectionCompletions' } })
    }
  )
  return data.attributes.outcome
}
