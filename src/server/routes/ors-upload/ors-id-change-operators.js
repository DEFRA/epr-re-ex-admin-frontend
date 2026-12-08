import { fetchOrganisationView } from '#server/common/helpers/fetch-organisation-view.js'

/**
 * @import { HapiRequest } from '#server/common/hapi-types.js'
 * @import { OrsIdChange, OrsIdChangeOfOperator } from './ors-id-changes.js'
 */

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
      fetchOrganisationView(request, organisationNumber).then(
        (organisation) => organisation.name
      )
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
