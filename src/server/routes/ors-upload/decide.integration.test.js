import * as cheerio from 'cheerio'
import { vi } from 'vitest'

import { config } from '#config/config.js'
import { statusCodes } from '#server/common/constants/status-codes.js'
import { getUserSession } from '#server/common/helpers/auth/get-user-session.js'
import { getCsrfToken } from '#server/common/test-helpers/csrf-helper.js'
import { mockUserSession } from '#server/common/test-helpers/fixtures.js'
import {
  decisionOn,
  flagOn,
  madeUpRegistrationServiceCopy as copy,
  madeUpReExSite as reExSite
} from '#server/common/test-helpers/site-match-decisions.js'
import { createMockOidcServer } from '#server/common/test-helpers/mock-oidc.js'
import { createServer } from '#server/server.js'
import { HttpResponse, http, server as mswServer } from '#vite/setup-msw.js'
import { registrationServiceSitesCache } from './sites-to-match.js'

vi.mock('#server/common/helpers/auth/get-user-session.js', () => ({
  getUserSession: vi.fn().mockReturnValue(null)
}))

vi.mock('#server/common/helpers/fetch-waste-record-years.js', () => ({
  fetchWasteRecordYears: vi.fn().mockResolvedValue(['2027', '2026'])
}))

/**
 * @import { OverseasSiteRow } from './overseas-sites-csv.js'
 * @import { RegistrationServiceSiteRow } from './controller.registration-service-download.js'
 * @import { SiteMatchDecision } from './site-match-decisions.js'
 * @import { InvestigationFlag } from './site-match-decisions.js'
 */

const registrationNumber = 'R26ER5000490001ST'
const queuePath = '/overseas-sites/matches/decide'

/** @param {string} orsId */
const sitePath = (orsId) => `${queuePath}/${registrationNumber}/${orsId}`

const jsonApi = 'application/vnd.api+json'

/**
 * A 2026 site in re-ex only. A registration service site shares its name and
 * address line 1 but not its town, and holds its ORS ID.
 */
const gangesMetals = reExSite({
  orsId: '002',
  overseasReprocessorName: 'Ganges Metals',
  addressLine1: '3 River Street',
  cityOrTown: 'Howrah',
  postcode: '711101'
})

const gangesMetalsCopy = copy({
  orsId: '002',
  siteId: 2,
  overseasReprocessorName: 'Ganges Metals',
  addressLine1: '3 River Street',
  cityOrTown: 'Kolkata'
})

/**
 * The same registration service site on a newer application in the same year,
 * listed after the others because the registration service lists its newest
 * application last.
 */
const gangesMetalsNewerCopy = {
  ...gangesMetalsCopy,
  applicationReference: 'APP-2',
  applicationStatus: 'Started',
  accreditationNumber: null,
  siteId: 7
}

/** A 2026 site paired with a registration service site at the same address. */
const metalWorks = reExSite({
  orsId: '005',
  overseasReprocessorName: 'Ganges Metal Works',
  addressLine1: '3 River Street'
})

const metalWorksCopy = copy({
  orsId: '005',
  siteId: 5,
  overseasReprocessorName: 'Ganges Metal Works',
  addressLine1: '3 River Street'
})

/** A 2026 site in re-ex only that shares nothing with the other side. */
const volgaFibres = reExSite({
  orsId: '003',
  overseasReprocessorName: 'Volga Fibres',
  addressLine1: '5 Quay Road'
})

const reExSites = [gangesMetals, metalWorks, volgaFibres]
const registrationServiceSites = [gangesMetalsCopy, metalWorksCopy]

describe('decide overseas site matches integration', () => {
  const backendUrl = config.get('eprBackendUrl')
  let server

  beforeAll(async () => {
    createMockOidcServer()
    server = await createServer()
    await server.initialize()
  })

  afterAll(async () => {
    await server.stop({ timeout: 0 })
  })

  beforeEach(() => {
    vi.mocked(getUserSession).mockResolvedValue(mockUserSession)
  })

  afterEach(() => {
    vi.clearAllMocks()
    registrationServiceSitesCache.clear()
  })

  const auth = { strategy: 'session', credentials: mockUserSession }

  /**
   * @param {{
   *   reEx?: OverseasSiteRow[] | number,
   *   registrationService?: RegistrationServiceSiteRow[] | number,
   *   decisions?: SiteMatchDecision[],
   *   decisionsAfterWrite?: (SiteMatchDecision | InvestigationFlag)[] | number,
   *   flags?: InvestigationFlag[],
   *   writeStatus?: number
   * }} answers - a number answers that request with that status, flags are
   *   listed among the decisions, and the decisions after a write are those
   *   read once the page has written one
   * @returns {{ method: string, path: string, contentType: string | null, accept: string | null, body: unknown }[]} the writes the page made
   */
  const stubBackend = ({
    reEx = reExSites,
    registrationService = registrationServiceSites,
    decisions = [],
    flags = [],
    decisionsAfterWrite = [...decisions, ...flags],
    writeStatus
  }) => {
    /** @type {{ method: string, path: string, contentType: string | null, accept: string | null, body: unknown }[]} */
    const writes = []
    /**
     * @param {Request} request
     * @param {number} status
     */
    const recordWrite = async (request, status) => {
      const isDelete = request.method === 'DELETE'
      writes.push({
        method: request.method,
        path: new URL(request.url).pathname,
        contentType: request.headers.get('content-type'),
        accept: request.headers.get('accept'),
        body: isDelete ? null : await request.json()
      })
      return new HttpResponse(
        writeStatus === undefined && !isDelete ? '{}' : null,
        {
          status: writeStatus ?? status,
          headers: { 'content-type': jsonApi }
        }
      )
    }
    mswServer.use(
      http.delete(
        `${backendUrl}/organisations/:organisationNumber/registrations/:registrationNumber/overseas-sites/:orsId/match-decision`,
        ({ request }) => recordWrite(request, statusCodes.noContent)
      ),
      http.get(`${backendUrl}/v1/admin/overseas-sites`, () =>
        Array.isArray(reEx)
          ? HttpResponse.json({ rows: reEx, pagination: {} })
          : new HttpResponse(null, { status: reEx })
      ),
      http.get(
        `${backendUrl}/v1/admin/registration-service/overseas-sites`,
        () =>
          Array.isArray(registrationService)
            ? HttpResponse.json({ rows: registrationService })
            : new HttpResponse(null, { status: registrationService })
      ),
      http.get(`${backendUrl}/overseas-site-match-decisions`, () => {
        const read = writes.length
          ? decisionsAfterWrite
          : [...decisions, ...flags]
        return Array.isArray(read)
          ? HttpResponse.json(
              { data: read.map((attributes) => ({ attributes })) },
              { headers: { 'content-type': jsonApi } }
            )
          : new HttpResponse(null, { status: read })
      }),
      http.post(`${backendUrl}/overseas-site-match-decisions`, ({ request }) =>
        recordWrite(request, statusCodes.created)
      ),
      http.patch(
        `${backendUrl}/organisations/:organisationNumber/registrations/:registrationNumber/overseas-sites/:orsId/match-decision`,
        ({ request }) => recordWrite(request, statusCodes.ok)
      )
    )
    return writes
  }

  /** @param {string} url */
  const getPage = async (url) => {
    const { result, statusCode, headers } = await server.inject({
      method: 'GET',
      url,
      auth
    })
    return { $: cheerio.load(result), statusCode, headers }
  }

  /**
   * Sends a form from the site page it is on, taking that page's crumb.
   *
   * @param {string} url
   * @param {Record<string, string>} form
   */
  const postForm = async (url, form) => {
    const pageUrl = url.replace(/\/(flag|flag\/clear)(?=\?|$)/, '')
    const { cookie, crumb } = await getCsrfToken(server, pageUrl, auth)
    const { result, statusCode, headers } = await server.inject({
      method: 'POST',
      url,
      auth,
      headers: { cookie },
      payload: { crumb, ...form }
    })
    return { $: cheerio.load(result), statusCode, headers }
  }

  /**
   * @param {cheerio.CheerioAPI} $
   * @param {string} selector
   */
  const textsOf = ($, selector) =>
    $(selector)
      .toArray()
      .map((element) => $(element).text().replaceAll(/\s+/g, ' ').trim())

  /**
   * The text of each candidate, with a bullet before each difference so they
   * read apart, leaving out its full details.
   *
   * @param {cheerio.CheerioAPI} $
   */
  const candidatesOf = ($) =>
    $('[data-testid="candidate"]')
      .toArray()
      .map((candidate) => {
        const $candidate = cheerio.load($(candidate).html() ?? '', null, false)
        $candidate('[data-testid="full-details"]').remove()
        $candidate('.app-site-differences li').prepend(' • ')
        return $candidate.root().text().replaceAll(/\s+/g, ' ').trim()
      })

  /**
   * The value of a candidate's "This one" button.
   *
   * @param {RegistrationServiceSiteRow} copyChosen
   */
  const choiceOf = ({ year, applicationReference, siteId }) =>
    `${year}|${applicationReference ?? ''}|${siteId}`

  test('Should return unauthorised when the user is not signed in', async () => {
    vi.mocked(getUserSession).mockResolvedValue(null)

    const { statusCode } = await server.inject({
      method: 'GET',
      url: queuePath
    })

    expect(statusCode).toBe(statusCodes.unauthorised)
  })

  test('Should refuse a user who cannot record decisions', async () => {
    vi.mocked(getUserSession).mockResolvedValue({
      ...mockUserSession,
      scopes: ['admin.read']
    })

    const { statusCode } = await getPage(sitePath('002'))

    expect(statusCode).toBe(statusCodes.forbidden)
  })

  test('Should open the first 2026 site that needs a person', async () => {
    stubBackend({})

    const { statusCode, headers } = await getPage(queuePath)

    expect(statusCode).toBe(statusCodes.found)
    expect(headers.location).toBe(sitePath('002'))
  })

  test('Should say so when no 2026 site needs a person', async () => {
    stubBackend({ reEx: [metalWorks] })

    const { $, statusCode } = await getPage(queuePath)

    expect(statusCode).toBe(statusCodes.ok)
    expect($('[data-testid="nothing-to-decide"]').text().trim()).toBe(
      'No 2026 overseas site needs a person to decide it.'
    )
  })

  test("Should show the 2026 site's details and why it needs a person", async () => {
    stubBackend({})

    const { $ } = await getPage(sitePath('002'))

    expect($('h1').text().trim()).toBe('Decide overseas site matches')
    expect($('[data-testid="site-heading"]').text().trim()).toBe(
      `Registration ${registrationNumber}, 2026 ORS ID 002`
    )
    expect($('[data-testid="site-name"]').text().trim()).toBe('Ganges Metals')
    expect(
      textsOf($, '[data-testid="site-details"] .govuk-summary-list__row')
    ).toEqual([
      'Address 3 River Street, Howrah, 711101',
      'Country India',
      'Packaging waste category steel',
      'Why it needs a person In re-ex only. ORS ID 002, Ganges Metals, 3 River Street in the registration service keeps its ORS ID'
    ])
    expect($('[data-testid="still-to-decide"]').text().trim()).toBe(
      '2 sites still need a person.'
    )
  })

  test('Should list every registration service site in the registration, most likely first, with what choosing it does', async () => {
    stubBackend({})

    const { $ } = await getPage(sitePath('002'))

    expect(candidatesOf($)).toEqual([
      'Ganges Metals ORS ID 002 Applications: 2027 Approved, ORS ID 002 Shares: same name • Town: −re-ex has Howrah +registration service has Kolkata ORS ID stays 002 This one',
      'Ganges Metal Works ORS ID 005 Applications: 2027 Approved, ORS ID 005 Shares: same address line 1 Already paired with 2026 site 005, Ganges Metal Works, 3 River Street • Name: −re-ex has Ganges Metals +registration service has Ganges Metal Works • Town: −re-ex has Howrah +registration service has Kolkata ORS ID changes from 005 to 002 Unpairs auto-matched 2026 site 005, Ganges Metal Works, 3 River Street This one'
    ])
    expect(
      $('[data-testid="candidate"] button[name="choice"]')
        .toArray()
        .map((button) => $(button).val())
    ).toEqual([choiceOf(gangesMetalsCopy), choiceOf(metalWorksCopy)])
  })

  test('Should link each candidate to a satellite map pinning it and the 2026 site', async () => {
    stubBackend({
      reEx: [
        { ...gangesMetals, coordinates: '22°35\'21.4"N 88°20\'50.0"E' },
        metalWorks
      ],
      registrationService: [
        { ...gangesMetalsCopy, coordinates: '22.5893, 88.3472' },
        metalWorksCopy
      ]
    })

    const { $ } = await getPage(sitePath('002'))

    expect(
      $('[data-testid="candidate"] [data-testid="map-link"]')
        .toArray()
        .map((link) => [$(link).text(), $(link).attr('href')])
    ).toEqual([
      [
        'Satellite map of both sites (opens in new tab)',
        'https://www.bing.com/maps?sp=point.22.589278_88.347222_2026%20site~point.22.5893_88.3472_Registration%20service%20site&style=h'
      ],
      [
        'Satellite map of the 2026 site only (opens in new tab)',
        'https://www.bing.com/maps?sp=point.22.589278_88.347222_2026%20site&style=h'
      ]
    ])
  })

  test('Should offer no map when neither site has coordinates', async () => {
    stubBackend({})

    const { $ } = await getPage(sitePath('002'))

    expect($('[data-testid="map-link"]')).toHaveLength(0)
  })

  test('Should show every detail of the 2026 site beside each candidate', async () => {
    stubBackend({})

    const { $ } = await getPage(sitePath('002'))

    const [fullDetails] = $('[data-testid="full-details"]').toArray()
    expect(textsOf(cheerio.load($(fullDetails).html() ?? ''), 'tr')).toEqual([
      'Field 2026 site (re-ex) This site (registration service)',
      'ORS ID 002 002',
      'Name Ganges Metals Ganges Metals',
      'Address line 1 3 River Street 3 River Street',
      'Address line 2 - -',
      'Town Howrah Kolkata',
      'Region - -',
      'Postcode 711101 -',
      'Country India India',
      'Packaging waste category steel steel',
      'Coordinates - -'
    ])
  })

  test('Should ask about a pair a person should check, showing the site it is paired with', async () => {
    const site = reExSite({
      overseasReprocessorName: 'Bengal Steelworks (formerly Acme Recycling)'
    })
    const partner = copy({
      overseasReprocessorName: 'Acme Recycling',
      applicationReference: null
    })
    stubBackend({ reEx: [site], registrationService: [partner] })

    const { $ } = await getPage(sitePath('001'))

    expect(
      textsOf($, '[data-testid="site-details"] .govuk-summary-list__row').at(-1)
    ).toBe(
      'Why it needs a person Paired with ORS ID 001, Acme Recycling, 12 Mill Road in the registration service. Check: former name'
    )
    expect(candidatesOf($)).toEqual([
      'Acme Recycling ORS ID 001 Applications: 2027 Approved, ORS ID 001 Shares: no conflicting details under a former name Paired with this 2026 site now ORS ID stays 001 This one'
    ])
    expect(
      $('[data-testid="candidate"] button[name="choice"]').first().val()
    ).toBe('2027||1')
  })

  test('Should say a candidate shares nothing when it shares nothing that pairs sites', async () => {
    stubBackend({})

    const { $ } = await getPage(sitePath('003'))

    expect(
      textsOf($, '[data-testid="candidate"] [data-testid="shares"]')
    ).toEqual([
      'Shares: nothing that pairs sites',
      'Shares: nothing that pairs sites'
    ])
  })

  test('Should offer none of these, an optional reason and a skip to the next site', async () => {
    stubBackend({})

    const { $ } = await getPage(sitePath('002'))

    expect($('button[name="choice"][value="none"]').text().trim()).toBe(
      'None of these'
    )
    expect($('label[for="reason"]').text().trim()).toBe(
      'Reason for your choice (optional)'
    )
    expect($('[data-testid="skip"]').attr('href')).toBe(sitePath('003'))
  })

  test('Should skip from the last site back to the first', async () => {
    stubBackend({})

    const { $ } = await getPage(sitePath('003'))

    expect($('[data-testid="skip"]').attr('href')).toBe(sitePath('002'))
  })

  test('Should open the first site that needs a person when the address names no 2026 site', async () => {
    stubBackend({})

    const { statusCode, headers } = await getPage(sitePath('009'))

    expect(statusCode).toBe(statusCodes.found)
    expect(headers.location).toBe(queuePath)
  })

  test('Should name by email a person with no name who decided a site', async () => {
    stubBackend({
      decisions: [
        decisionOn(gangesMetals, [gangesMetalsCopy], {
          decidedBy: { id: 'user-2', email: 'tim@example.com' }
        })
      ]
    })

    const { $ } = await getPage(sitePath('002'))

    expect($('[data-testid="matched-by"]').text().trim()).toBe(
      'Decided by tim@example.com on 1 December 2026'
    )
  })

  test('Should record every copy of the chosen registration service site, then open the next site', async () => {
    const writes = stubBackend({
      registrationService: [...registrationServiceSites, gangesMetalsNewerCopy]
    })

    const { statusCode, headers } = await postForm(sitePath('002'), {
      choice: choiceOf(gangesMetalsCopy),
      reason: 'Same company, town spelt differently'
    })

    expect(statusCode).toBe(statusCodes.found)
    expect(headers.location).toBe(sitePath('003'))
    expect(writes).toEqual([
      {
        method: 'POST',
        path: '/overseas-site-match-decisions',
        contentType: jsonApi,
        accept: jsonApi,
        body: {
          data: {
            type: 'overseasSiteMatchDecisions',
            attributes: {
              organisationNumber: '500049',
              registrationNumber,
              orsId: '002',
              counterpart: [
                { year: 2027, applicationReference: 'APP-1', siteId: 2 },
                { year: 2027, applicationReference: 'APP-2', siteId: 7 }
              ],
              reason: 'Same company, town spelt differently'
            }
          }
        }
      }
    ])
  })

  test('Should record that a site has no registration service site, with no reason', async () => {
    const writes = stubBackend({})

    await postForm(sitePath('002'), { choice: 'none', reason: '' })

    expect(writes).toEqual([
      expect.objectContaining({
        body: {
          data: {
            type: 'overseasSiteMatchDecisions',
            attributes: expect.objectContaining({ counterpart: [], reason: '' })
          }
        }
      })
    ])
  })

  test('Should change the decision of a site that already has one', async () => {
    const writes = stubBackend({ decisions: [decisionOn(gangesMetals, [])] })

    await postForm(sitePath('002'), { choice: 'none' })

    expect(writes).toEqual([
      {
        method: 'PATCH',
        path: `/organisations/500049/registrations/${registrationNumber}/overseas-sites/002/match-decision`,
        contentType: jsonApi,
        accept: jsonApi,
        body: {
          data: {
            type: 'overseasSiteMatchDecisions',
            id: `500049/${registrationNumber}/002`,
            attributes: { counterpart: [], reason: '' }
          }
        }
      }
    ])
  })

  test('Should open the queue once the last site that needs a person is decided', async () => {
    stubBackend({ reEx: [gangesMetals, metalWorks] })

    const { headers } = await postForm(sitePath('002'), { choice: 'none' })

    expect(headers.location).toBe(queuePath)
  })

  test('Should open the next site that still needs a person once the decision is recorded', async () => {
    stubBackend({
      decisionsAfterWrite: [
        decisionOn(gangesMetals, []),
        decisionOn(volgaFibres, [], { reason: 'Decided by a colleague' })
      ]
    })

    const { headers } = await postForm(sitePath('002'), { choice: 'none' })

    expect(headers.location).toBe(queuePath)
  })

  test('Should open the queue when the sites cannot be read again once the decision is recorded', async () => {
    stubBackend({ decisionsAfterWrite: statusCodes.internalServerError })

    const { headers } = await postForm(sitePath('002'), { choice: 'none' })

    expect(headers.location).toBe(queuePath)
  })

  test('Should say the decision was not recorded when the backend refuses it, keeping the site open', async () => {
    stubBackend({ writeStatus: statusCodes.internalServerError })

    const { $, statusCode } = await postForm(sitePath('002'), {
      choice: 'none',
      reason: 'No such site in the registration service'
    })

    expect(statusCode).toBe(statusCodes.ok)
    expect($('.govuk-error-summary').text()).toContain(
      'Your decision was not recorded. Please try again.'
    )
    expect($('.govuk-error-summary a').attr('href')).toBe('#candidates')
    expect($('#candidates').text()).toBe('Registration service candidates')
    expect($('[data-testid="site-name"]').text().trim()).toBe('Ganges Metals')
    expect($('textarea[name="reason"]').text()).toBe(
      'No such site in the registration service'
    )
  })

  test('Should ask for a choice again when the chosen registration service site is no longer a candidate', async () => {
    const writes = stubBackend({})

    const { $, statusCode } = await postForm(sitePath('002'), {
      choice: '2027|APP-1|99'
    })

    expect(statusCode).toBe(statusCodes.ok)
    expect(writes).toEqual([])
    expect($('.govuk-error-summary').text()).toContain(
      'The registration service site you chose has changed. Choose again.'
    )
  })

  test('Should open the first site that needs a person when a decision is sent for no 2026 site', async () => {
    const writes = stubBackend({})
    const { cookie, crumb } = await getCsrfToken(server, sitePath('002'), auth)

    const { headers } = await server.inject({
      method: 'POST',
      url: sitePath('009'),
      auth,
      headers: { cookie },
      payload: { crumb, choice: 'none' }
    })

    expect(headers.location).toBe(queuePath)
    expect(writes).toEqual([])
  })

  test('Should explain a failure to read the sites before recording a decision', async () => {
    stubBackend({})
    const { cookie, crumb } = await getCsrfToken(server, sitePath('002'), auth)
    stubBackend({ reEx: statusCodes.internalServerError })

    const { result, statusCode } = await server.inject({
      method: 'POST',
      url: sitePath('002'),
      auth,
      headers: { cookie },
      payload: { crumb, choice: 'none' }
    })

    expect(statusCode).toBe(statusCodes.ok)
    expect(cheerio.load(result)('.govuk-error-summary').text()).toContain(
      'There was a problem matching the overseas reprocessing sites. Please try again.'
    )
  })

  test('Should explain a failure to read the sites when opening the queue', async () => {
    stubBackend({ reEx: statusCodes.internalServerError })

    const { $, statusCode } = await getPage(queuePath)

    expect(statusCode).toBe(statusCodes.ok)
    expect($('.govuk-error-summary').text()).toContain(
      'There was a problem matching the overseas reprocessing sites. Please try again.'
    )
  })

  test('Should say when the registration service could not be read', async () => {
    stubBackend({ registrationService: statusCodes.badGateway })

    const { $ } = await getPage(sitePath('002'))

    expect($('.govuk-error-summary').text()).toContain(
      'The registration service did not respond. Please try again later.'
    )
  })

  test('Should show a site a person has decided, with its decision, and skip on to the first site that needs a person', async () => {
    const renamed = { ...metalWorks, overseasReprocessorName: 'Metal Works' }
    stubBackend({
      reEx: [gangesMetals, renamed, volgaFibres],
      decisions: [decisionOn(renamed, [metalWorksCopy], { reason: 'Renamed' })]
    })

    const { $ } = await getPage(sitePath('005'))

    expect($('[data-testid="matched-by"]').text().trim()).toBe(
      'Decided by Ann Maintainer on 1 December 2026: Renamed'
    )
    expect(
      textsOf($, '[data-testid="site-details"] .govuk-summary-list__key')
    ).toEqual(['Address', 'Country', 'Packaging waste category'])
    expect(candidatesOf($)[0]).toContain('Chosen for this 2026 site')
    expect($('[data-testid="none-chosen"]')).toHaveLength(0)
    expect($('[data-testid="skip"]').attr('href')).toBe(sitePath('002'))
  })

  test('Should mark "None of these" on a site a person decided has no registration service site', async () => {
    stubBackend({ decisions: [decisionOn(gangesMetals, [])] })

    const { $ } = await getPage(sitePath('002'))

    expect($('[data-testid="none-chosen"]').text().trim()).toBe(
      'Chosen for this 2026 site'
    )
    expect(candidatesOf($).join(' ')).not.toContain('Chosen for this 2026 site')
  })

  test('Should change the decision of a site a person has decided', async () => {
    const renamed = { ...metalWorks, overseasReprocessorName: 'Metal Works' }
    const writes = stubBackend({
      reEx: [gangesMetals, renamed, volgaFibres],
      decisions: [decisionOn(renamed, [metalWorksCopy])]
    })

    const { headers } = await postForm(sitePath('005'), { choice: 'none' })

    expect(writes.map(({ method }) => method)).toEqual(['PATCH'])
    expect(headers.location).toBe(sitePath('002'))
  })

  test('Should offer a registration service site another decision chose, saying choosing it undoes that decision', async () => {
    const renamed = { ...metalWorks, overseasReprocessorName: 'Metal Works' }
    stubBackend({
      reEx: [gangesMetals, renamed, volgaFibres],
      decisions: [decisionOn(renamed, [metalWorksCopy])]
    })

    const { $ } = await getPage(sitePath('002'))

    const [, decidedElsewhere] = $('[data-testid="candidate"]').toArray()
    expect(
      $(decidedElsewhere).find('[data-testid="undoes"]').text().trim()
    ).toBe(
      'Undoes decision by Ann Maintainer on 1 December 2026 for 2026 site 005, Metal Works, 3 River Street'
    )
    expect($(decidedElsewhere).find('button').val()).toBe(
      choiceOf(metalWorksCopy)
    )
  })

  test('Should undo the other 2026 site’s decision, then record the registration service site it chose', async () => {
    const renamed = { ...metalWorks, overseasReprocessorName: 'Metal Works' }
    const writes = stubBackend({
      reEx: [gangesMetals, renamed, volgaFibres],
      decisions: [decisionOn(renamed, [metalWorksCopy])]
    })

    await postForm(sitePath('002'), { choice: choiceOf(metalWorksCopy) })

    expect(writes.map(({ method, path }) => [method, path])).toEqual([
      [
        'DELETE',
        `/organisations/500049/registrations/${registrationNumber}/overseas-sites/005/match-decision`
      ],
      ['POST', '/overseas-site-match-decisions']
    ])
  })

  test('Should settle a site with the decision it records, so the site leaves the queue', async () => {
    const writes = stubBackend({
      registrationService: [...registrationServiceSites, gangesMetalsNewerCopy]
    })
    await postForm(sitePath('002'), { choice: choiceOf(gangesMetalsCopy) })
    const [{ body }] = writes
    const recorded =
      /** @type {{ data: { attributes: Partial<SiteMatchDecision> } }} */ (body)
    stubBackend({
      registrationService: [...registrationServiceSites, gangesMetalsNewerCopy],
      decisions: [
        { ...decisionOn(gangesMetals, []), ...recorded.data.attributes }
      ]
    })

    const { headers } = await getPage(queuePath)
    const { $ } = await getPage(sitePath('002'))

    expect(headers.location).toBe(sitePath('003'))
    expect($('[data-testid="matched-by"]').text().trim()).toBe(
      'Decided by Ann Maintainer on 1 December 2026'
    )
  })

  test('Should explain a failure to read the sites', async () => {
    stubBackend({ reEx: statusCodes.internalServerError })

    const { $, statusCode } = await getPage(sitePath('002'))

    expect(statusCode).toBe(statusCodes.ok)
    expect($('.govuk-error-summary').text()).toContain(
      'There was a problem matching the overseas reprocessing sites. Please try again.'
    )
  })

  test('Should link the matching page to the sites that need a person', async () => {
    stubBackend({})

    const { $ } = await getPage('/overseas-sites/matches?year=2026')

    expect($('[data-testid="decide-link"]').attr('href')).toBe(queuePath)
  })

  describe('the current match', () => {
    test('Should show the registration service site the rules matched a site with, and offer to unmatch it', async () => {
      stubBackend({})

      const { $ } = await getPage(sitePath('005'))

      const banner = $('[data-testid="current-match"]')
      expect(banner.find('.govuk-notification-banner__heading').text()).toBe(
        'Currently matched with'
      )
      expect(
        textsOf(cheerio.load(banner.html() ?? ''), '.govuk-summary-list__row')
      ).toEqual([
        'Registration service site Ganges Metal Works',
        'Address 3 River Street, Kolkata',
        'ORS ID 005',
        'Applications 2027 Approved, ORS ID 005'
      ])
      expect($('[data-testid="matched-by"]').text()).toBe(
        'Matched by the matching rules'
      )
      expect($('[data-testid="unmatch"]').val()).toBe('none')
    })

    test('Should say who matched a site a person decided, and offer to unmatch it', async () => {
      stubBackend({ decisions: [decisionOn(gangesMetals, [gangesMetalsCopy])] })

      const { $ } = await getPage(sitePath('002'))

      expect($('[data-testid="matched-by"]').text()).toBe(
        'Decided by Ann Maintainer on 1 December 2026'
      )
      expect($('[data-testid="unmatch"]')).toHaveLength(1)
    })

    test('Should say a person matched a site with no registration service site, with nothing to unmatch', async () => {
      stubBackend({ decisions: [decisionOn(gangesMetals, [])] })

      const { $ } = await getPage(sitePath('002'))

      expect(
        $(
          '[data-testid="current-match"] .govuk-notification-banner__heading'
        ).text()
      ).toBe('Currently matched with no registration service site')
      expect($('[data-testid="unmatch"]')).toHaveLength(0)
    })

    test('Should show no current match for a site that is matched with nothing yet', async () => {
      stubBackend({})

      const { $ } = await getPage(sitePath('002'))

      expect($('[data-testid="current-match"]')).toHaveLength(0)
    })

    test('Should unmatch a site by recording that it has no registration service site', async () => {
      const writes = stubBackend({})

      await postForm(sitePath('005'), { choice: 'none' })

      expect(writes).toEqual([
        expect.objectContaining({
          method: 'POST',
          path: '/overseas-site-match-decisions',
          body: {
            data: {
              type: 'overseasSiteMatchDecisions',
              attributes: expect.objectContaining({
                orsId: '005',
                counterpart: []
              })
            }
          }
        })
      ])
    })
  })

  describe('flagging a site for investigation', () => {
    const note = 'Two sites at one address'

    test('Should flag a site with what needs investigating, then open the next site', async () => {
      const writes = stubBackend({})

      const { statusCode, headers } = await postForm(
        `${sitePath('002')}/flag`,
        {
          note
        }
      )

      expect(statusCode).toBe(statusCodes.found)
      expect(headers.location).toBe(sitePath('003'))
      expect(writes).toEqual([
        {
          method: 'POST',
          path: '/overseas-site-match-decisions',
          contentType: jsonApi,
          accept: jsonApi,
          body: {
            data: {
              type: 'overseasSiteMatchDecisions',
              attributes: {
                organisationNumber: '500049',
                registrationNumber,
                orsId: '002',
                counterpart: null,
                reason: note
              }
            }
          }
        }
      ])
    })

    test('Should flag a site a person decided by changing its decision', async () => {
      const writes = stubBackend({ decisions: [decisionOn(gangesMetals, [])] })

      await postForm(`${sitePath('002')}/flag`, { note })

      expect(writes).toEqual([
        expect.objectContaining({
          method: 'PATCH',
          path: `/organisations/500049/registrations/${registrationNumber}/overseas-sites/002/match-decision`,
          body: {
            data: expect.objectContaining({
              attributes: { counterpart: null, reason: note }
            })
          }
        })
      ])
    })

    test('Should flag a site with no note', async () => {
      const writes = stubBackend({})

      const { headers } = await postForm(`${sitePath('002')}/flag`, {
        note: '  '
      })

      expect(headers.location).toBe(sitePath('003'))
      expect(writes).toEqual([
        expect.objectContaining({
          body: {
            data: expect.objectContaining({
              attributes: expect.objectContaining({
                counterpart: null,
                reason: ''
              })
            })
          }
        })
      ])
    })

    test('Should show a flag with no note without one', async () => {
      stubBackend({ flags: [flagOn(gangesMetals, '')] })

      const { $ } = await getPage(sitePath('002'))

      expect($('[data-testid="flagged"]').text()).toBe(
        'Flagged for investigation by Ann Maintainer on 2 December 2026'
      )
    })

    test('Should say the site was not flagged when the backend refuses, keeping the note', async () => {
      stubBackend({ writeStatus: statusCodes.internalServerError })

      const { $ } = await postForm(`${sitePath('002')}/flag`, { note })

      expect($('.govuk-error-summary').text()).toContain(
        'The site was not flagged. Please try again.'
      )
      expect($('#note').text()).toBe(note)
    })

    test('Should leave a flag already on the site, opening the next site', async () => {
      const writes = stubBackend({ flags: [flagOn(gangesMetals, note)] })

      const { headers } = await postForm(`${sitePath('002')}/flag`, { note })

      expect(writes).toEqual([])
      expect(headers.location).toBe(sitePath('003'))
    })

    test('Should show who flagged a site and why, offering to clear it instead of flagging it again', async () => {
      stubBackend({ flags: [flagOn(gangesMetals, note)] })

      const { $ } = await getPage(sitePath('002'))

      expect($('[data-testid="flagged"]').text()).toBe(
        `Flagged for investigation by Ann Maintainer on 2 December 2026: ${note}`
      )
      expect($('[data-testid="clear-flag"]')).toHaveLength(1)
      expect($('[data-testid="flag-for-investigation"]')).toHaveLength(0)
    })

    test('Should name by email a person with no name who flagged a site', async () => {
      stubBackend({
        flags: [
          flagOn(gangesMetals, note, {
            decidedBy: { id: 'user-2', email: 'tim@example.com' }
          })
        ]
      })

      const { $ } = await getPage(sitePath('002'))

      expect($('[data-testid="flagged"]').text()).toBe(
        `Flagged for investigation by tim@example.com on 2 December 2026: ${note}`
      )
    })

    test('Should clear a flag, then show the site again', async () => {
      const writes = stubBackend({ flags: [flagOn(gangesMetals, note)] })

      const { headers } = await postForm(`${sitePath('002')}/flag/clear`, {})

      expect(headers.location).toBe(sitePath('002'))
      expect(writes).toEqual([
        expect.objectContaining({
          method: 'DELETE',
          path: `/organisations/500049/registrations/${registrationNumber}/overseas-sites/002/match-decision`
        })
      ])
    })

    test('Should say the flag was not cleared when the backend refuses', async () => {
      stubBackend({
        flags: [flagOn(gangesMetals, note)],
        writeStatus: statusCodes.internalServerError
      })

      const { $ } = await postForm(`${sitePath('002')}/flag/clear`, {})

      expect($('.govuk-error-summary').text()).toContain(
        'The flag was not cleared. Please try again.'
      )
    })

    test('Should ask about flagged sites after every other site, counting them', async () => {
      stubBackend({ flags: [flagOn(gangesMetals, note)] })

      const { headers } = await getPage(queuePath)
      const { $ } = await getPage(sitePath('003'))

      expect(headers.location).toBe(sitePath('003'))
      expect($('[data-testid="still-to-decide"]').text().trim()).toBe(
        '2 sites still need a person (1 flagged for investigation).'
      )
      expect($('[data-testid="skip"]').attr('href')).toBe(sitePath('002'))
    })

    test('Should ask a person about a flagged site the rules settled', async () => {
      stubBackend({ flags: [flagOn(metalWorks, note)] })

      const { $ } = await getPage(sitePath('002'))

      expect($('[data-testid="still-to-decide"]').text().trim()).toBe(
        '3 sites still need a person (1 flagged for investigation).'
      )
    })

    test('Should decide a flagged site by changing its flag into the decision', async () => {
      const writes = stubBackend({ flags: [flagOn(gangesMetals, note)] })

      await postForm(sitePath('002'), { choice: 'none', reason: 'Checked' })

      expect(writes).toEqual([
        expect.objectContaining({
          method: 'PATCH',
          path: `/organisations/500049/registrations/${registrationNumber}/overseas-sites/002/match-decision`,
          body: {
            data: expect.objectContaining({
              attributes: { counterpart: [], reason: 'Checked' }
            })
          }
        })
      ])
    })

    test('Should leave a flagged site to the matching rules, showing their match', async () => {
      stubBackend({ flags: [flagOn(metalWorks, note)] })

      const { $ } = await getPage(sitePath('005'))

      expect($('[data-testid="matched-by"]').text()).toBe(
        'Matched by the matching rules'
      )
    })

    test('Should open the first site that needs a person when a flag is sent for no 2026 site', async () => {
      stubBackend({})

      const { headers } = await postForm(`${sitePath('404')}/flag`, { note })

      expect(headers.location).toBe(queuePath)
    })

    test('Should explain a failure to read the sites before flagging one', async () => {
      stubBackend({ reEx: statusCodes.internalServerError })

      const { $ } = await postForm(`${sitePath('002')}/flag`, { note })

      expect($('.govuk-error-summary').text()).toContain(
        'There was a problem matching the overseas reprocessing sites. Please try again.'
      )
    })
  })

  test('Should head each group of candidates once, before its first candidate', async () => {
    stubBackend({})

    const { $ } = await getPage(sitePath('002'))

    expect(
      textsOf(
        $,
        '[data-testid="candidate-group"], [data-testid="candidate"] .app-candidate__name'
      )
    ).toEqual([
      'Same name',
      'Ganges Metals',
      'No coordinates',
      'Ganges Metal Works'
    ])
  })

  describe('hiding candidates matched to another 2026 site', () => {
    const hidden = (path) => `${path}?hide=taken`

    test('Should offer to hide the candidates the rules matched to another 2026 site, showing them all until asked', async () => {
      stubBackend({})

      const { $ } = await getPage(sitePath('002'))

      expect($('[data-testid="taken-toggle"]').text()).toBe(
        'Hide candidates already matched to another 2026 site (1)'
      )
      expect($('[data-testid="taken-toggle"]').attr('href')).toBe(
        hidden(sitePath('002'))
      )
      expect($('[data-testid="candidate"]')).toHaveLength(2)
    })

    test('Should hide them when asked, offering to show them again and keeping them hidden on the next site', async () => {
      stubBackend({})

      const { $ } = await getPage(hidden(sitePath('002')))

      expect(textsOf($, '[data-testid="candidate"] h3')).toEqual([
        'Ganges Metals'
      ])
      expect($('[data-testid="taken-toggle"]').text()).toBe(
        'Show candidates already matched to another 2026 site (1)'
      )
      expect($('[data-testid="taken-toggle"]').attr('href')).toBe(
        sitePath('002')
      )
      expect($('[data-testid="skip"]').attr('href')).toBe(
        hidden(sitePath('003'))
      )
    })

    test('Should offer nothing to hide when no candidate is matched to another 2026 site', async () => {
      stubBackend({})

      const { $ } = await getPage(sitePath('005'))

      expect($('[data-testid="taken-toggle"]')).toHaveLength(0)
    })

    test('Should keep them hidden on the site opened after a decision, a flag or clearing a flag', async () => {
      stubBackend({ flags: [flagOn(volgaFibres, '')] })

      const decided = await postForm(hidden(sitePath('002')), {
        choice: 'none'
      })
      const flagged = await postForm(hidden(`${sitePath('002')}/flag`), {
        note: ''
      })
      const cleared = await postForm(
        hidden(`${sitePath('003')}/flag/clear`),
        {}
      )
      const queue = await getPage(hidden(queuePath))

      expect(decided.headers.location).toBe(hidden(sitePath('003')))
      expect(flagged.headers.location).toBe(hidden(sitePath('003')))
      expect(cleared.headers.location).toBe(hidden(sitePath('003')))
      expect(queue.headers.location).toBe(hidden(sitePath('002')))
    })
  })

  describe('the coordinates of each candidate', () => {
    test('Should say roughly how far apart the 2026 site and each candidate are', async () => {
      stubBackend({
        reEx: [{ ...gangesMetals, coordinates: '22.5893, 88.3472' }],
        registrationService: [
          { ...gangesMetalsCopy, coordinates: '22.5911, 88.3472' },
          metalWorksCopy
        ]
      })

      const { $ } = await getPage(sitePath('002'))

      expect(
        textsOf($, '[data-testid="candidate"] [data-testid="distance"]')
      ).toEqual([
        'About 200 metres apart',
        'No distance: the registration service site has no coordinates that can be read'
      ])
    })
  })

  describe('reading the registration service at most once every five minutes', () => {
    const fiveMinutes = 5 * 60 * 1000

    /**
     * Answers each read of the registration service's sites in turn, the last
     * answer repeating, and counts the reads.
     *
     * @param {(RegistrationServiceSiteRow[] | number)[]} answers - a number
     *   answers with that status
     */
    const stubRegistrationServiceReads = (answers) => {
      stubBackend({})
      const reads = { count: 0 }
      mswServer.use(
        http.get(
          `${backendUrl}/v1/admin/registration-service/overseas-sites`,
          () => {
            const answer = answers[Math.min(reads.count, answers.length - 1)]
            reads.count += 1
            return Array.isArray(answer)
              ? HttpResponse.json({ rows: answer })
              : new HttpResponse(null, { status: answer })
          }
        )
      )
      return reads
    }

    afterEach(() => {
      vi.useRealTimers()
    })

    test('Should read the registration service once while a person opens the queue, opens a site and records a decision', async () => {
      const reads = stubRegistrationServiceReads([registrationServiceSites])

      await getPage(queuePath)
      await getPage(sitePath('002'))
      const { headers } = await postForm(sitePath('002'), { choice: 'none' })

      expect(headers.location).toBe(sitePath('003'))
      expect(reads.count).toBe(1)
    })

    test('Should read the registration service again once its sites are five minutes old', async () => {
      vi.useFakeTimers({ toFake: ['Date'] })
      const reads = stubRegistrationServiceReads([
        registrationServiceSites,
        [{ ...gangesMetalsCopy, cityOrTown: 'Calcutta' }, metalWorksCopy]
      ])

      const before = await getPage(sitePath('002'))
      vi.advanceTimersByTime(fiveMinutes - 1)
      const stillCached = await getPage(sitePath('002'))
      vi.advanceTimersByTime(1)
      const after = await getPage(sitePath('002'))

      expect(reads.count).toBe(2)
      expect(candidatesOf(before.$).join()).not.toContain('Calcutta')
      expect(candidatesOf(stillCached.$).join()).not.toContain('Calcutta')
      expect(candidatesOf(after.$).join()).toContain('Calcutta')
    })

    test('Should read the registration service again after a read fails', async () => {
      const reads = stubRegistrationServiceReads([
        statusCodes.badGateway,
        registrationServiceSites
      ])

      const failed = await getPage(sitePath('002'))
      const { $ } = await getPage(sitePath('002'))

      expect(failed.$('.govuk-error-summary').text()).toContain(
        'The registration service did not respond. Please try again later.'
      )
      expect($('.govuk-error-summary')).toHaveLength(0)
      expect(reads.count).toBe(2)
    })
  })
})
