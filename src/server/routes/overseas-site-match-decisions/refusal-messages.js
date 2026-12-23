/** @import { Boom } from '@hapi/boom' */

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
 * @param {Boom} error
 * @param {ChangedCopy[]} copies - the copies the changes sent were to
 */
export const refusalMessagesOf = (error, copies) => {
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
