import { fetchJsonFromBackend } from '#server/common/helpers/fetch-json-from-backend.js'

/**
 * @import { HapiRequest } from '#server/common/hapi-types.js'
 * @import { OrganisationListItem } from '#server/routes/organisations/helpers.js'
 * @import { OrsIdChange, OrsIdChangeOfOperator } from './ors-id-changes.js'
 */

/** An operator the backend does not hold, told to the admin as its message. */
export class OperatorNotFoundError extends Error {}

/**
 * The operator's name, from the organisation search, which reads only the
 * organisations the service holds.
 *
 * @param {HapiRequest} request
 * @param {string} organisationNumber
 * @returns {Promise<string>}
 */
const fetchOperatorName = async (request, organisationNumber) => {
  const params = new URLSearchParams({ organisationNumber, pageSize: '1' })
  /** @type {{ items: OrganisationListItem[] }} */
  const { items } = await fetchJsonFromBackend(
    request,
    `/organisations?${params}`
  )
  const [operator] = items
  if (!operator) {
    throw new OperatorNotFoundError(
      `The operator with organisation number ${organisationNumber} could not be found, so the list of ORS ID changes cannot name it.`
    )
  }
  return operator.name
}

/**
 * The changes, each with the name of the operator whose registration it is.
 * Each operator is read once. An operator the backend cannot find fails the
 * read, so no change goes out without its operator's name.
 *
 * @param {HapiRequest} request
 * @param {OrsIdChange[]} changes
 * @returns {Promise<OrsIdChangeOfOperator[]>}
 */
export const withOperatorNames = (request, changes) => {
  /** @type {Map<string, Promise<string>>} */
  const operatorNames = new Map()

  /** @param {string} organisationNumber */
  const operatorNameOf = (organisationNumber) => {
    const name =
      operatorNames.get(organisationNumber) ??
      fetchOperatorName(request, organisationNumber)
    operatorNames.set(organisationNumber, name)
    return name
  }

  return Promise.all(
    changes.map(async (change) => ({
      ...change,
      operatorName: await operatorNameOf(change.organisationNumber)
    }))
  )
}
