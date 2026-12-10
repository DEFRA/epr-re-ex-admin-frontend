import * as cheerio from 'cheerio'
import { vi } from 'vitest'

import { config } from '#config/config.js'
import { statusCodes } from '#server/common/constants/status-codes.js'
import { getUserSession } from '#server/common/helpers/auth/get-user-session.js'
import { getCsrfToken } from '#server/common/test-helpers/csrf-helper.js'
import { mockUserSession } from '#server/common/test-helpers/fixtures.js'
import {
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

/**
 * @import { OverseasSiteRow } from './overseas-sites-csv.js'
 * @import { RegistrationServiceSiteRow } from './controller.registration-service-download.js'
 * @import { Correction, CorrectionPreview } from './ors-id-corrections.js'
 */

const jsonApi = 'application/vnd.api+json'

const listPath = '/overseas-sites/matches/ors-id-changes/apply'

/** @param {string} registrationNumber */
const registrationPath = (registrationNumber) =>
  `${listPath}/${registrationNumber}`

const steel = {
  orgId: 500049,
  registrationNumber: 'R26ER5000490001ST'
}

const paper = {
  orgId: 500050,
  registrationNumber: 'R26ER5000500001PA',
  packagingWasteCategory: 'paper'
}

/** Two registrations, each with one site the registration service numbers differently. */
const reExSites = [
  reExSite({ ...steel, orsId: '002' }),
  reExSite({
    ...paper,
    orsId: '003',
    overseasReprocessorName: 'Andes Paper',
    addressLine1: '1 Calle Uno'
  })
]

const registrationServiceSites = [
  copy({ ...steel, orsId: '007', siteId: 4 }),
  copy({
    ...paper,
    orsId: '008',
    siteId: 2,
    applicationReference: null,
    overseasReprocessorName: 'Andes Paper',
    addressLine1: '1 Calle Uno'
  })
]

/** A 2026 site with no counterpart, which needs a person to decide it. */
const volgaFibres = reExSite({
  ...steel,
  orsId: '004',
  overseasReprocessorName: 'Volga Fibres',
  addressLine1: '5 Quay Road'
})

/** @type {CorrectionPreview} */
const steelPreview = {
  changed: true,
  sites: [
    { siteId: 4, previousOrsId: '007', orsId: '002', outcome: 'corrected' }
  ]
}

/** @type {Correction} */
const paperCorrection = {
  organisationNumber: '500050',
  registrationNumber: 'R26ER5000500001PA',
  status: 'corrected',
  changes: [
    { copy: { year: 2027, siteId: 2 }, newOrsId: '003', previousOrsId: '008' }
  ],
  correctedBy: {
    id: 'user-2',
    email: 'maintainer@example.com',
    name: 'Ann Maintainer'
  },
  correctedAt: '2026-12-10T10:30:00.000Z'
}

/**
 * A JSON:API error document, as epr-backend refuses a write.
 *
 * @param {number} status
 * @param {{ code: string, title: string, detail?: string, source?: { pointer: string } }[]} errors
 */
const refusal = (status, errors) =>
  HttpResponse.json(
    { errors: errors.map((error) => ({ status: String(status), ...error })) },
    { status, headers: { 'content-type': jsonApi } }
  )

/**
 * A write the page made to epr-backend.
 * @typedef {{
 *   path: string,
 *   body: { data: { type: string, attributes: { changes: unknown[] } } }
 * }} Write
 */

/**
 * epr-backend's answer to a completion.
 *
 * @param {'confirmed' | 'removed'} outcome
 */
const completion = (outcome) =>
  HttpResponse.json(
    {
      data: {
        type: 'orsIdCorrectionCompletions',
        id: 'x',
        attributes: { outcome }
      }
    },
    { headers: { 'content-type': jsonApi } }
  )

/**
 * A made-up correction of the paper registration whose outcome is not known.
 *
 * @type {Correction}
 */
const paperPending = {
  ...paperCorrection,
  status: 'pending',
  changes: [
    ...paperCorrection.changes,
    {
      copy: { year: 2027, applicationReference: 'APP-2', siteId: 5 },
      newOrsId: null,
      previousOrsId: null
    }
  ]
}

describe('apply the ORS ID changes integration', () => {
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
   *   reEx?: OverseasSiteRow[],
   *   registrationService?: RegistrationServiceSiteRow[],
   *   corrections?: Correction[] | number,
   *   preview?: () => Response,
   *   apply?: () => Response,
   *   complete?: () => Response
   * }} answers - a number answers that read with that status
   * @returns {Write[]} the writes the page made
   */
  const stubBackend = ({
    reEx = reExSites,
    registrationService = registrationServiceSites,
    corrections = [],
    preview = () =>
      HttpResponse.json(
        {
          data: {
            type: 'orsIdCorrectionPreviews',
            id: 'x',
            attributes: steelPreview
          }
        },
        { headers: { 'content-type': jsonApi } }
      ),
    apply = () =>
      HttpResponse.json(
        { data: { type: 'orsIdCorrections', id: 'x', attributes: {} } },
        { status: statusCodes.created, headers: { 'content-type': jsonApi } }
      ),
    complete = () => completion('confirmed')
  } = {}) => {
    /** @type {Write[]} */
    const writes = []
    /** @param {Request} request */
    const recordWrite = async (request) => {
      writes.push({
        path: new URL(request.url).pathname,
        body: await request.json()
      })
    }
    mswServer.use(
      http.get(`${backendUrl}/v1/admin/overseas-sites`, () =>
        HttpResponse.json({ rows: reEx, pagination: {} })
      ),
      http.get(
        `${backendUrl}/v1/admin/registration-service/overseas-sites`,
        () => HttpResponse.json({ rows: registrationService })
      ),
      http.get(`${backendUrl}/overseas-site-match-decisions`, () =>
        HttpResponse.json(
          { data: [] },
          { headers: { 'content-type': jsonApi } }
        )
      ),
      http.get(`${backendUrl}/ors-id-corrections`, () =>
        Array.isArray(corrections)
          ? HttpResponse.json(
              { data: corrections.map((attributes) => ({ attributes })) },
              { headers: { 'content-type': jsonApi } }
            )
          : new HttpResponse(null, { status: corrections })
      ),
      http.post(
        `${backendUrl}/ors-id-correction-previews`,
        async ({ request }) => {
          await recordWrite(request)
          return preview()
        }
      ),
      http.post(`${backendUrl}/ors-id-corrections`, async ({ request }) => {
        await recordWrite(request)
        return apply()
      }),
      http.post(
        `${backendUrl}/organisations/:organisationNumber/registrations/:registrationNumber/ors-id-correction/completions`,
        async ({ request }) => {
          await recordWrite(request)
          return complete()
        }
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
   * Applies a registration's changes from its preview, or as though the
   * person had previewed the changes with the fingerprint given.
   *
   * @param {string} registrationNumber
   * @param {string} [previewed]
   */
  const apply = async (registrationNumber, previewed) => {
    const fingerprint =
      previewed ??
      (await getPage(registrationPath(registrationNumber)))
        .$('input[name="previewed"]')
        .val()
    const { cookie, crumb } = await getCsrfToken(server, listPath, auth)
    const { result, statusCode, headers } = await server.inject({
      method: 'POST',
      url: registrationPath(registrationNumber),
      auth,
      headers: { cookie },
      payload: { crumb, previewed: fingerprint }
    })
    return { $: cheerio.load(result), statusCode, headers }
  }

  /** @param {string} registrationNumber */
  const check = async (registrationNumber) => {
    const { cookie, crumb } = await getCsrfToken(server, listPath, auth)
    const { result, statusCode, headers } = await server.inject({
      method: 'POST',
      url: `${registrationPath(registrationNumber)}/check`,
      auth,
      headers: { cookie },
      payload: { crumb }
    })
    return { $: cheerio.load(result), statusCode, headers }
  }

  /**
   * The writes that settled a registration whose outcome was not known.
   *
   * @param {Write[]} writes
   */
  const completionsIn = (writes) =>
    writes.filter(({ path }) => path.endsWith('/completions'))

  /**
   * The writes that applied a registration's changes.
   *
   * @param {Write[]} writes
   */
  const appliesIn = (writes) =>
    writes.filter(({ path }) => path === '/ors-id-corrections')

  /**
   * @param {cheerio.CheerioAPI} $
   * @param {string} selector
   */
  const textsOf = ($, selector) =>
    $(selector)
      .toArray()
      .map((element) => $(element).text().replaceAll(/\s+/g, ' ').trim())

  test('Should return unauthorised when the user is not signed in', async () => {
    vi.mocked(getUserSession).mockResolvedValue(null)

    const { statusCode } = await server.inject({ method: 'GET', url: listPath })

    expect(statusCode).toBe(statusCodes.unauthorised)
  })

  test('Should refuse a user who cannot record decisions', async () => {
    vi.mocked(getUserSession).mockResolvedValue({
      ...mockUserSession,
      scopes: ['admin.read']
    })

    const { statusCode } = await getPage(registrationPath('R26ER5000490001ST'))

    expect(statusCode).toBe(statusCodes.forbidden)
  })

  describe('the list of registrations', () => {
    test('Should list each registration with changes, offering to preview each one not yet applied', async () => {
      stubBackend()

      const { $, statusCode } = await getPage(listPath)

      expect(statusCode).toBe(statusCodes.ok)
      expect(textsOf($, '[data-testid="registrations"] tbody tr')).toEqual([
        'R26ER5000490001ST 500049 1 Not applied Preview registration R26ER5000490001ST',
        'R26ER5000500001PA 500050 1 Not applied Preview registration R26ER5000500001PA'
      ])
      expect($('[data-testid="registrations"] a').first().attr('href')).toBe(
        registrationPath('R26ER5000490001ST')
      )
    })

    test('Should show a registration number as text, never as markup', async () => {
      const marked = { registrationNumber: 'R26<b>X</b>' }
      stubBackend({
        reEx: [reExSite({ ...steel, ...marked, orsId: '002' })],
        registrationService: [
          copy({ ...steel, ...marked, orsId: '007', siteId: 4 })
        ]
      })

      const { $ } = await getPage(listPath)

      expect($('[data-testid="registrations"] b')).toHaveLength(0)
      expect($('[data-testid="registrations"] a').attr('href')).toBe(
        `${listPath}/R26%3Cb%3EX%3C%2Fb%3E`
      )
      expect(textsOf($, '[data-testid="registrations"] a')).toEqual([
        'Preview registration R26<b>X</b>'
      ])
    })

    test('Should show who applied a registration’s changes and when, with no preview, even once its changes are gone', async () => {
      stubBackend({ reEx: [reExSites[0]], corrections: [paperCorrection] })

      const { $ } = await getPage(listPath)

      expect(textsOf($, '[data-testid="registrations"] tbody tr')).toEqual([
        'R26ER5000490001ST 500049 1 Not applied Preview registration R26ER5000490001ST',
        'R26ER5000500001PA 500050 1 Applied by Ann Maintainer on 10 December 2026 at 10:30am'
      ])
    })

    test('Should name by email someone with no name', async () => {
      stubBackend({
        reEx: [reExSites[0]],
        corrections: [
          {
            ...paperCorrection,
            correctedBy: { id: 'user-3', email: 'nameless@example.com' }
          }
        ]
      })

      const { $ } = await getPage(listPath)

      expect(textsOf($, '[data-testid="registrations"] tbody tr').at(1)).toBe(
        'R26ER5000500001PA 500050 1 Applied by nameless@example.com on 10 December 2026 at 10:30am'
      )
    })

    test('Should say nothing was applied for a registration with no record of it', async () => {
      stubBackend({ corrections: [paperCorrection] })

      const { $ } = await getPage(`${listPath}?applied=R26ER5000490001ST`)

      expect($('[data-testid="applied"]')).toHaveLength(0)
    })

    test('Should link back to the matching of the year whose changes these are', async () => {
      stubBackend()

      const { $ } = await getPage(listPath)

      expect($('a:contains("Back to the matching")').attr('href')).toBe(
        '/overseas-sites/matches?year=2026'
      )
    })

    test('Should say which registration’s changes were just applied', async () => {
      stubBackend({ corrections: [paperCorrection] })

      const { $ } = await getPage(`${listPath}?applied=R26ER5000500001PA`)

      expect(textsOf($, '[data-testid="applied"]')).toEqual([
        'Success The ORS ID changes for registration R26ER5000500001PA are applied.'
      ])
    })

    test('Should send a person to the matching while the list of changes is not ready', async () => {
      stubBackend({
        reEx: [...reExSites, volgaFibres]
      })

      const { statusCode, headers } = await getPage(listPath)

      expect(statusCode).toBe(statusCodes.found)
      expect(headers.location).toBe('/overseas-sites/matches?year=2026')
    })

    test('Should say so when the applied registrations cannot be read', async () => {
      stubBackend({ corrections: statusCodes.internalServerError })

      const { $ } = await getPage(listPath)

      expect(textsOf($, '.govuk-error-summary__list li')).toEqual([
        'The ORS ID changes could not be read. Please try again.'
      ])
      expect($('[data-testid="registrations"]')).toHaveLength(0)
    })
  })

  describe('a registration’s preview', () => {
    test('Should ask the registration service what the changes would do, and offer to apply them', async () => {
      const writes = stubBackend()

      const { $, statusCode } = await getPage(
        registrationPath('R26ER5000490001ST')
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(writes).toEqual([
        {
          path: '/ors-id-correction-previews',
          body: {
            data: {
              type: 'orsIdCorrectionPreviews',
              attributes: {
                organisationNumber: '500049',
                registrationNumber: 'R26ER5000490001ST',
                changes: [
                  {
                    copy: {
                      year: 2027,
                      applicationReference: 'APP-1',
                      siteId: 4
                    },
                    newOrsId: '002'
                  }
                ]
              }
            }
          }
        }
      ])
      expect(textsOf($, '[data-testid="changes"] tbody tr')).toEqual([
        '2027 APP-1 4 Bengal Steelworks 007 002'
      ])
      expect(textsOf($, '[data-testid="outcome"] tbody tr')).toEqual([
        '4 007 002 corrected'
      ])
      expect($('[data-testid="apply"]')).toHaveLength(1)
    })

    test('Should name a copy with no application reference by its year alone', async () => {
      const writes = stubBackend()

      const { $ } = await getPage(registrationPath('R26ER5000500001PA'))

      expect(writes[0].body).toMatchObject({
        data: {
          attributes: {
            changes: [{ copy: { year: 2027, siteId: 2 }, newOrsId: '003' }]
          }
        }
      })
      expect(textsOf($, '[data-testid="changes"] tbody tr')).toEqual([
        '2027 2 Andes Paper 008 003'
      ])
    })

    test('Should show a copy with no ORS ID yet, and one the registration service gives a new ORS ID', async () => {
      stubBackend({
        reEx: [reExSites[0]],
        registrationService: [
          copy({ ...steel, orsId: null, siteId: 4 }),
          copy({
            ...steel,
            orsId: '002',
            siteId: 5,
            overseasReprocessorName: null,
            addressLine1: '5 Quay Road'
          })
        ],
        preview: () =>
          HttpResponse.json(
            {
              data: {
                attributes: {
                  changed: true,
                  sites: [
                    {
                      siteId: 4,
                      previousOrsId: null,
                      orsId: '002',
                      outcome: 'corrected'
                    },
                    {
                      siteId: 5,
                      previousOrsId: '002',
                      orsId: '011',
                      outcome: 'generated'
                    }
                  ]
                }
              }
            },
            { headers: { 'content-type': jsonApi } }
          )
      })

      const { $ } = await getPage(registrationPath('R26ER5000490001ST'))

      expect(textsOf($, '[data-testid="changes"] tbody tr')).toEqual([
        '2027 APP-1 4 Bengal Steelworks 002',
        '2027 APP-1 5 002 A new one'
      ])
      expect(textsOf($, '[data-testid="outcome"] tbody tr')).toEqual([
        '4 002 corrected',
        '5 002 011 generated'
      ])
    })

    test('Should say so when the applied registrations cannot be read, previewing nothing', async () => {
      const writes = stubBackend({
        corrections: statusCodes.internalServerError
      })

      const { $ } = await getPage(registrationPath('R26ER5000490001ST'))

      expect(textsOf($, '.govuk-error-summary__list li')).toEqual([
        'The ORS ID changes could not be read. Please try again.'
      ])
      expect(writes).toEqual([])
    })

    test('Should send a person to the matching while the list of changes is not ready', async () => {
      stubBackend({ reEx: [...reExSites, volgaFibres] })

      const { statusCode, headers } = await getPage(
        registrationPath('R26ER5000490001ST')
      )

      expect(statusCode).toBe(statusCodes.found)
      expect(headers.location).toBe('/overseas-sites/matches?year=2026')
    })

    test('Should say when the registration service says the changes would change nothing', async () => {
      stubBackend({
        preview: () =>
          HttpResponse.json(
            { data: { attributes: { changed: false, sites: [] } } },
            { headers: { 'content-type': jsonApi } }
          )
      })

      const { $ } = await getPage(registrationPath('R26ER5000490001ST'))

      expect(textsOf($, '[data-testid="unchanged"]')).toEqual([
        'The registration service says every site already has the ORS ID asked for. Applying the changes records that.'
      ])
      expect($('[data-testid="apply"]')).toHaveLength(1)
    })

    test('Should give the registration service’s refusal and offer no apply', async () => {
      stubBackend({
        preview: () =>
          refusal(422, [
            {
              code: 'registration-service-refused',
              title: 'The registration service refused the correction',
              detail:
                'ors_id_capacity_exceeded: There is no room for new ORS IDs above 999'
            }
          ])
      })

      const { $ } = await getPage(registrationPath('R26ER5000490001ST'))

      expect(textsOf($, '.govuk-error-summary__list li')).toEqual([
        'The registration service refused the changes: ors_id_capacity_exceeded: There is no room for new ORS IDs above 999'
      ])
      expect($('[data-testid="apply"]')).toHaveLength(0)
    })

    test('Should say so when the registration service cannot be asked', async () => {
      stubBackend({
        preview: () =>
          new HttpResponse(null, { status: statusCodes.badGateway })
      })

      const { $ } = await getPage(registrationPath('R26ER5000490001ST'))

      expect(textsOf($, '.govuk-error-summary__list li')).toEqual([
        'The registration service could not say what the changes would do. Please try again.'
      ])
      expect($('[data-testid="apply"]')).toHaveLength(0)
    })

    test('Should go back to the list for a registration already applied', async () => {
      const writes = stubBackend({ corrections: [paperCorrection] })

      const { statusCode, headers } = await getPage(
        registrationPath('R26ER5000500001PA')
      )

      expect(statusCode).toBe(statusCodes.found)
      expect(headers.location).toBe(listPath)
      expect(writes).toEqual([])
    })

    test('Should go back to the list for a registration with no changes', async () => {
      stubBackend()

      const { statusCode, headers } = await getPage(
        registrationPath('R26ER9999990001ST')
      )

      expect(statusCode).toBe(statusCodes.found)
      expect(headers.location).toBe(listPath)
    })
  })

  describe('applying a registration’s changes', () => {
    test('Should have the registration service apply the changes, then go back to the list saying so', async () => {
      const writes = stubBackend()

      const { statusCode, headers } = await apply('R26ER5000490001ST')

      expect(statusCode).toBe(statusCodes.found)
      expect(headers.location).toBe(`${listPath}?applied=R26ER5000490001ST`)
      expect(appliesIn(writes)).toEqual([
        {
          path: '/ors-id-corrections',
          body: {
            data: {
              type: 'orsIdCorrections',
              attributes: {
                organisationNumber: '500049',
                registrationNumber: 'R26ER5000490001ST',
                changes: [
                  {
                    copy: {
                      year: 2027,
                      applicationReference: 'APP-1',
                      siteId: 4
                    },
                    newOrsId: '002'
                  }
                ]
              }
            }
          }
        }
      ])
    })

    test('Should go back to the list when someone has already applied them', async () => {
      stubBackend({
        apply: () =>
          refusal(409, [
            {
              code: 'correction-exists',
              title: "The registration's ORS IDs have already been corrected"
            }
          ])
      })

      const { statusCode, headers } = await apply('R26ER5000490001ST')

      expect(statusCode).toBe(statusCodes.found)
      expect(headers.location).toBe(listPath)
    })

    test('Should give each reason epr-backend refuses the changes for once, naming the sites it concerns', async () => {
      const atTheChange = { pointer: '/data/attributes/changes/0' }
      const refused = {
        code: 'registration-service-refused',
        title: 'The registration service refused the correction',
        detail: 'duplicate_ors_id: Two sites would have ORS ID 002',
        source: atTheChange
      }
      stubBackend({
        apply: () =>
          refusal(422, [
            refused,
            refused,
            {
              code: 'indistinct-sites',
              title:
                'The registration service cannot yet tell these copies apart',
              source: atTheChange
            },
            {
              code: 'registration-service-refused',
              title: 'The registration service refused the correction'
            }
          ])
      })

      const { $ } = await apply('R26ER5000490001ST')

      expect(textsOf($, '.govuk-error-summary__list li')).toEqual([
        'The registration service refused the changes: duplicate_ors_id: Two sites would have ORS ID 002 (site 4 in 2027)',
        'The changes cannot be applied: The registration service cannot yet tell these copies apart (site 4 in 2027)',
        'The registration service refused the changes: The registration service refused the correction'
      ])
      expect($('[data-testid="apply"]')).toHaveLength(0)
    })

    test('Should say the registration service refused the changes when epr-backend gives no reason', async () => {
      stubBackend({
        apply: () =>
          new HttpResponse(null, { status: statusCodes.unprocessableEntity })
      })

      const { $ } = await apply('R26ER5000490001ST')

      expect(textsOf($, '.govuk-error-summary__list li')).toEqual([
        'The registration service refused the changes.'
      ])
    })

    test('Should say the outcome is not known when the registration service fails, offering a fresh preview', async () => {
      stubBackend({
        apply: () =>
          refusal(502, [
            {
              code: 'registration-service-failed',
              title: 'The registration service did not answer as it should',
              detail:
                'Whether it corrected the ORS IDs is not known. Preview the correction to find out before trying again.'
            }
          ])
      })

      const { $ } = await apply('R26ER5000490001ST')

      expect(textsOf($, '.govuk-error-summary__list li')).toEqual([
        'Whether the ORS ID changes were applied is not known. Check with the registration service to find out.'
      ])
      expect(textsOf($, '[data-testid="again"]')).toEqual([
        'Check whether they were applied'
      ])
      expect($('[data-testid="again"]').attr('href')).toBe(
        registrationPath('R26ER5000490001ST')
      )
      expect($('[data-testid="apply"]')).toHaveLength(0)
    })

    test('Should go back to the list for a registration with no changes, applying nothing', async () => {
      const writes = stubBackend({ reEx: [reExSites[1]] })

      const { statusCode, headers } = await apply(
        'R26ER5000490001ST',
        'a fingerprint'
      )

      expect(statusCode).toBe(statusCodes.found)
      expect(headers.location).toBe(listPath)
      expect(appliesIn(writes)).toEqual([])
    })

    test('Should go back to the list for a registration already applied, applying nothing', async () => {
      const writes = stubBackend({ corrections: [paperCorrection] })

      const { statusCode, headers } = await apply(
        'R26ER5000500001PA',
        'a fingerprint'
      )

      expect(statusCode).toBe(statusCodes.found)
      expect(headers.location).toBe(listPath)
      expect(writes).toEqual([])
    })

    test('Should go back to the list for a registration applied whose changes are gone, applying nothing', async () => {
      const writes = stubBackend({
        reEx: [reExSites[0]],
        corrections: [paperCorrection]
      })

      const { statusCode, headers } = await apply(
        'R26ER5000500001PA',
        'a fingerprint'
      )

      expect(statusCode).toBe(statusCodes.found)
      expect(headers.location).toBe(listPath)
      expect(writes).toEqual([])
    })

    test('Should apply nothing when the changes differ from those previewed, offering a fresh preview', async () => {
      const writes = stubBackend()

      const { $ } = await apply('R26ER5000490001ST', 'a stale fingerprint')

      expect(textsOf($, '.govuk-error-summary__list li')).toEqual([
        'The changes have changed since you previewed them. Preview them again before applying them.'
      ])
      expect(textsOf($, '[data-testid="again"]')).toEqual([
        'Preview the changes again'
      ])
      expect($('[data-testid="again"]').attr('href')).toBe(
        registrationPath('R26ER5000490001ST')
      )
      expect($('[data-testid="apply"]')).toHaveLength(0)
      expect(writes).toEqual([])
    })

    test('Should send a copy with an empty application reference by its year alone', async () => {
      const writes = stubBackend({
        registrationService: [
          { ...registrationServiceSites[0], applicationReference: '' },
          registrationServiceSites[1]
        ]
      })

      await apply('R26ER5000490001ST')

      expect(
        appliesIn(writes).map(({ body }) => body.data.attributes.changes)
      ).toEqual([[{ copy: { year: 2027, siteId: 4 }, newOrsId: '002' }]])
    })

    test('Should say the outcome is not known when epr-backend refuses the write for another conflict', async () => {
      stubBackend({
        apply: () =>
          refusal(409, [
            {
              code: 'type-mismatch',
              title: 'The resource type does not match this collection'
            }
          ])
      })

      const { statusCode, $ } = await apply('R26ER5000490001ST')

      expect(statusCode).toBe(statusCodes.ok)
      expect(textsOf($, '.govuk-error-summary__list li')).toEqual([
        'Whether the ORS ID changes were applied is not known. Check with the registration service to find out.'
      ])
    })

    test('Should say the registration service refused the changes when epr-backend gives errors it cannot read', async () => {
      stubBackend({
        apply: () =>
          HttpResponse.json(
            { errors: [null, {}] },
            {
              status: statusCodes.unprocessableEntity,
              headers: { 'content-type': jsonApi }
            }
          )
      })

      const { $ } = await apply('R26ER5000490001ST')

      expect(textsOf($, '.govuk-error-summary__list li')).toEqual([
        'The registration service refused the changes.'
      ])
    })
  })

  describe('a registration whose outcome is not known', () => {
    test('Should show it on the list, with who sent its changes and when, offering to check it', async () => {
      stubBackend({ corrections: [paperPending] })

      const { $ } = await getPage(listPath)

      expect(textsOf($, '[data-testid="registrations"] tbody tr').at(1)).toBe(
        'R26ER5000500001PA 500050 2 Outcome not known: sent by Ann Maintainer on 10 December 2026 at 10:30am Check registration R26ER5000500001PA'
      )
      expect(
        $('[data-testid="registrations"] tbody tr').eq(1).find('a').attr('href')
      ).toBe(registrationPath('R26ER5000500001PA'))
    })

    test('Should say nothing was applied while its outcome is not known', async () => {
      stubBackend({ corrections: [paperPending] })

      const { $ } = await getPage(`${listPath}?applied=R26ER5000500001PA`)

      expect($('[data-testid="applied"]')).toHaveLength(0)
    })

    test('Should show the changes sent, offering to check with the registration service, and preview nothing', async () => {
      const writes = stubBackend({ corrections: [paperPending] })

      const { $ } = await getPage(registrationPath('R26ER5000500001PA'))

      expect(textsOf($, '[data-testid="sent"]')).toEqual([
        'Ann Maintainer sent the changes to the registration service on 10 December 2026 at 10:30am. It did not say whether it applied them.'
      ])
      expect(textsOf($, '[data-testid="changes"] tbody tr')).toEqual([
        '2027 2 008 003',
        '2027 APP-2 5 A new one'
      ])
      expect($('[data-testid="check"]').closest('form').attr('action')).toBe(
        `${registrationPath('R26ER5000500001PA')}/check`
      )
      expect($('[data-testid="apply"]')).toHaveLength(0)
      expect(writes).toEqual([])
    })

    test('Should send an apply back to the registration’s page, applying nothing', async () => {
      const writes = stubBackend({ corrections: [paperPending] })

      const { statusCode, headers } = await apply(
        'R26ER5000500001PA',
        'a fingerprint'
      )

      expect(statusCode).toBe(statusCodes.found)
      expect(headers.location).toBe(registrationPath('R26ER5000500001PA'))
      expect(appliesIn(writes)).toEqual([])
    })

    test('Should still show it while the matching is not ready', async () => {
      stubBackend({
        reEx: [...reExSites, volgaFibres],
        corrections: [paperPending]
      })

      const { $ } = await getPage(registrationPath('R26ER5000500001PA'))

      expect($('[data-testid="check"]')).toHaveLength(1)
    })
  })

  describe('checking with the registration service', () => {
    test('Should have epr-backend settle the registration, then go back to the list saying it is applied when every change is in place', async () => {
      const writes = stubBackend({ corrections: [paperPending] })

      const { statusCode, headers } = await check('R26ER5000500001PA')

      expect(statusCode).toBe(statusCodes.found)
      expect(headers.location).toBe(`${listPath}?applied=R26ER5000500001PA`)
      expect(completionsIn(writes)).toEqual([
        {
          path: '/organisations/500050/registrations/R26ER5000500001PA/ors-id-correction/completions',
          body: { data: { type: 'orsIdCorrectionCompletions' } }
        }
      ])
    })

    test('Should go back to the list when the registration service holds none of the changes, so they can be applied again', async () => {
      stubBackend({
        corrections: [paperPending],
        complete: () => completion('removed')
      })

      const { statusCode, headers } = await check('R26ER5000500001PA')

      expect(statusCode).toBe(statusCodes.found)
      expect(headers.location).toBe(listPath)
    })

    test.for([
      {
        code: 'send-in-progress',
        message:
          'The changes may still be on their way to the registration service. Try again in a minute.'
      },
      {
        code: 'outcome-unclear',
        message:
          'The registration service holds some of the changes but not all of them. Compare the registration service with the changes before checking again.'
      }
    ])(
      'Should say why epr-backend cannot settle it yet when it answers $code',
      async ({ code, message }) => {
        stubBackend({
          corrections: [paperPending],
          complete: () => refusal(409, [{ code, title: 'Not yet' }])
        })

        const { $ } = await check('R26ER5000500001PA')

        expect(textsOf($, '.govuk-error-summary__list li')).toEqual([message])
        expect($('[data-testid="check"]')).toHaveLength(1)
      }
    )

    test('Should say so when the registration service cannot be checked', async () => {
      stubBackend({
        corrections: [paperPending],
        complete: () =>
          refusal(502, [
            {
              code: 'registration-service-failed',
              title: 'The registration service did not answer as it should'
            }
          ])
      })

      const { $ } = await check('R26ER5000500001PA')

      expect(textsOf($, '.govuk-error-summary__list li')).toEqual([
        'The registration service could not be checked. Please try again.'
      ])
    })

    test('Should go back to the list when someone else settled it meanwhile', async () => {
      stubBackend({
        corrections: [paperPending],
        complete: () =>
          refusal(409, [
            {
              code: 'correction-complete',
              title: "The registration's correction already has its outcome"
            }
          ])
      })

      const { statusCode, headers } = await check('R26ER5000500001PA')

      expect(statusCode).toBe(statusCodes.found)
      expect(headers.location).toBe(listPath)
    })

    test('Should go back to the list for a registration whose outcome is known, checking nothing', async () => {
      const writes = stubBackend({ corrections: [paperCorrection] })

      const { statusCode, headers } = await check('R26ER5000500001PA')

      expect(statusCode).toBe(statusCodes.found)
      expect(headers.location).toBe(listPath)
      expect(completionsIn(writes)).toEqual([])
    })

    test('Should say so when the registrations cannot be read', async () => {
      stubBackend({ corrections: [paperPending] })
      const { cookie, crumb } = await getCsrfToken(server, listPath, auth)
      stubBackend({ corrections: statusCodes.internalServerError })

      const { result } = await server.inject({
        method: 'POST',
        url: `${registrationPath('R26ER5000500001PA')}/check`,
        auth,
        headers: { cookie },
        payload: { crumb }
      })

      expect(
        textsOf(cheerio.load(result), '.govuk-error-summary__list li')
      ).toEqual(['The ORS ID changes could not be read. Please try again.'])
    })
  })

  describe('a registration applied that still has changes', () => {
    test('Should say how many remain', async () => {
      stubBackend({ corrections: [paperCorrection] })

      const { $ } = await getPage(listPath)

      expect(textsOf($, '[data-testid="registrations"] tbody tr').at(1)).toBe(
        'R26ER5000500001PA 500050 1 Applied by Ann Maintainer on 10 December 2026 at 10:30am. Changes still to apply: 1'
      )
    })
  })

  describe('the list while the matching is not ready', () => {
    test('Should still show the registrations with corrections, saying the rest show once the matching is ready', async () => {
      stubBackend({
        reEx: [...reExSites, volgaFibres],
        corrections: [paperCorrection]
      })

      const { $ } = await getPage(listPath)

      expect(textsOf($, '[data-testid="registrations"] tbody tr')).toEqual([
        'R26ER5000500001PA 500050 1 Applied by Ann Maintainer on 10 December 2026 at 10:30am'
      ])
      expect(textsOf($, '[data-testid="not-ready"]')).toEqual([
        'Registrations with changes still to apply show here once every site in the matching is decided.'
      ])
      expect($('[data-testid="not-ready"] a').attr('href')).toBe(
        '/overseas-sites/matches?year=2026'
      )
    })
  })
})
