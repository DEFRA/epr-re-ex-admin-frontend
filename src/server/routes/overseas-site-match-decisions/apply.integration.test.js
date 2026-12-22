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
} from './test-helpers/site-match-decisions.js'
import { createMockOidcServer } from '#server/common/test-helpers/mock-oidc.js'
import { createServer } from '#server/server.js'
import { HttpResponse, http, server as mswServer } from '#vite/setup-msw.js'
import { registrationServiceSitesCache } from './sites-to-match.js'

vi.mock('#server/common/helpers/auth/get-user-session.js', () => ({
  getUserSession: vi.fn().mockReturnValue(null)
}))

/**
 * @import { OverseasSiteRow } from '#server/routes/ors-upload/overseas-sites-csv.js'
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

const sitesWithSteelApplied = [
  copy({ ...steel, orsId: '002', siteId: 4 }),
  registrationServiceSites[1]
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
  pairs: [{ from: '007', to: '002', outcome: 'corrected', years: [2027] }],
  warnings: []
}

/** @type {Correction} */
const paperCorrection = {
  organisationNumber: '500050',
  registrationNumber: 'R26ER5000500001PA',
  status: 'applied',
  changes: [
    { copy: { year: 2027, siteId: 2 }, currentOrsId: '008', newOrsId: '003' }
  ],
  appliedBy: {
    id: 'user-2',
    email: 'maintainer@example.com',
    name: 'Ann Maintainer'
  },
  appliedAt: '2026-12-10T10:30:00.000Z'
}

/** @type {Correction} */
const steelCorrection = {
  ...paperCorrection,
  organisationNumber: '500049',
  registrationNumber: 'R26ER5000490001ST',
  changes: [
    {
      copy: { year: 2027, applicationReference: 'APP-1', siteId: 4 },
      currentOrsId: '007',
      newOrsId: '002'
    }
  ]
}

/**
 * The records epr-backend keeps of a correction, one on each site its changes
 * take an ORS ID to or move a copy off.
 *
 * @param {Correction} correction
 */
const recordsOf = ({
  organisationNumber,
  registrationNumber,
  status,
  changes,
  appliedBy,
  appliedAt
}) => {
  /** @type {Map<string, { copy: object, from: string, to: string | null }[]>} */
  const movesBySite = new Map()
  for (const { copy, currentOrsId, newOrsId } of changes) {
    const orsId = newOrsId ?? currentOrsId
    movesBySite.set(orsId, [
      ...(movesBySite.get(orsId) ?? []),
      { copy, from: currentOrsId, to: newOrsId }
    ])
  }
  return [...movesBySite].map(([orsId, moves]) => ({
    attributes: {
      organisationNumber,
      registrationNumber,
      orsId,
      application: {
        status,
        requestId: `request-of-${registrationNumber}`,
        moves,
        appliedBy,
        appliedAt
      }
    }
  }))
}

/** What the registration service says it did beyond each site's record. */
const appliedAnswer = {
  requestId: 'request-1',
  released: [],
  warnings: [],
  applications: []
}

/** @param {object} [meta] */
const appliedOf = (meta = appliedAnswer) =>
  HttpResponse.json(
    { data: [], meta },
    { headers: { 'content-type': jsonApi } }
  )

/**
 * epr-backend's preview, with what the registration service says it would do.
 *
 * @param {CorrectionPreview} result
 */
const previewOf = (result) =>
  HttpResponse.json(
    {
      data: {
        type: 'orsIdCorrectionPreviews',
        id: 'x',
        attributes: { result: { ...result, released: [], applications: [] } }
      }
    },
    { headers: { 'content-type': jsonApi } }
  )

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
      currentOrsId: '009',
      newOrsId: null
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

  /**
   * The registration each read of the registration service's sites asked
   * for, or `all` where it asked for every registration.
   * @type {string[]}
   */
  let registrationServiceReads = []

  afterEach(() => {
    vi.clearAllMocks()
    registrationServiceSitesCache.clear()
    registrationServiceReads = []
  })

  const auth = { strategy: 'session', credentials: mockUserSession }

  /**
   * @param {{
   *   reEx?: OverseasSiteRow[],
   *   registrationService?: RegistrationServiceSiteRow[] | (() => RegistrationServiceSiteRow[]),
   *   registrationFilterIgnored?: boolean,
   *   corrections?: Correction[] | number,
   *   preview?: () => Response,
   *   apply?: () => Response
   * }} answers - a number answers that read with that status, and a
   *   function gives the registration service's sites as each read finds them,
   *   with every registration's where the backend ignores the filter
   * @returns {Write[]} the writes the page made
   */
  const stubBackend = ({
    reEx = reExSites,
    registrationService = registrationServiceSites,
    registrationFilterIgnored = false,
    corrections = [],
    preview = () => previewOf(steelPreview),
    apply = () => appliedOf()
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
        ({ request }) => {
          const registrationNumber = new URL(request.url).searchParams.get(
            'filter[registrationNumber]'
          )
          registrationServiceReads.push(registrationNumber ?? 'all')
          const rows =
            typeof registrationService === 'function'
              ? registrationService()
              : registrationService
          return HttpResponse.json({
            rows: rows.filter(
              (row) =>
                registrationFilterIgnored ||
                registrationNumber === null ||
                row.registrationNumber === registrationNumber
            )
          })
        }
      ),
      http.get(`${backendUrl}/overseas-site-match-decisions`, () =>
        Array.isArray(corrections)
          ? HttpResponse.json(
              { data: corrections.flatMap(recordsOf) },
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
      })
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
   * The fingerprint of the changes a registration's preview shows.
   *
   * @param {string} registrationNumber
   * @returns {Promise<string | undefined>}
   */
  const previewedOf = async (registrationNumber) => {
    const { $ } = await getPage(registrationPath(registrationNumber))
    return $('input[name="previewed"]').attr('value')
  }

  /**
   * Applies a registration's changes from its preview, or as though the
   * person had previewed the changes with the fingerprint given.
   *
   * @param {string} registrationNumber
   * @param {string} [previewed]
   */
  const apply = async (registrationNumber, previewed) => {
    const fingerprint = previewed ?? (await previewedOf(registrationNumber))
    const { cookie, crumb } = await getCsrfToken(server, listPath, auth)
    const { result, statusCode, headers } = await server.inject({
      method: 'POST',
      url: registrationPath(registrationNumber),
      auth,
      headers: { cookie },
      payload: { crumb, previewed: fingerprint }
    })
    return { $: cheerio.load(result), statusCode, headers, cookie }
  }

  /**
   * The cookies a browser holds after a response that may set some, each
   * one set replacing the one of its name.
   *
   * @param {string} cookie - the cookies it sent
   * @param {Record<string, unknown>} headers - the response's headers
   */
  const cookiesAfter = (cookie, headers) => {
    const set = [headers['set-cookie'] ?? []]
      .flat()
      .map((setCookie) => String(setCookie).split(';')[0])
    /** @param {string} pair */
    const nameOf = (pair) => pair.split('=')[0].trim()
    const replaced = new Set(set.map(nameOf))
    return [
      ...cookie.split(';').filter((pair) => !replaced.has(nameOf(pair))),
      ...set
    ].join('; ')
  }

  /** @param {string} registrationNumber */
  const sendAgain = async (registrationNumber) => {
    const { cookie, crumb } = await getCsrfToken(server, listPath, auth)
    const { result, statusCode, headers } = await server.inject({
      method: 'POST',
      url: `${registrationPath(registrationNumber)}/send-again`,
      auth,
      headers: { cookie },
      payload: { crumb }
    })
    return { $: cheerio.load(result), statusCode, headers }
  }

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

    test('Should say to preview a registration’s changes, apply them, and send them again where the outcome is not known', async () => {
      stubBackend()

      const { $ } = await getPage(listPath)

      expect(textsOf($, '[data-testid="how-to-apply"]')).toEqual([
        "Preview a registration's changes, then apply them. Where the registration service did not say whether it applied a registration's changes, send them again to find out."
      ])
      expect($('main').text()).not.toContain('check with')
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

    test('Should show who applied a registration’s changes and when, linking to its page, even once its changes are gone', async () => {
      stubBackend({ reEx: [reExSites[0]], corrections: [paperCorrection] })

      const { $ } = await getPage(listPath)

      expect(textsOf($, '[data-testid="registrations"] tbody tr')).toEqual([
        'R26ER5000490001ST 500049 1 Not applied Preview registration R26ER5000490001ST',
        'R26ER5000500001PA 500050 1 Applied by Ann Maintainer on 10 December 2026 at 10:30am View registration R26ER5000500001PA'
      ])
      expect($('[data-testid="registrations"] a').last().attr('href')).toBe(
        registrationPath('R26ER5000500001PA')
      )
    })

    test('Should name by email someone with no name', async () => {
      stubBackend({
        reEx: [reExSites[0]],
        corrections: [
          {
            ...paperCorrection,
            appliedBy: { id: 'user-3', email: 'nameless@example.com' }
          }
        ]
      })

      const { $ } = await getPage(listPath)

      expect(textsOf($, '[data-testid="registrations"] tbody tr').at(1)).toBe(
        'R26ER5000500001PA 500050 1 Applied by nameless@example.com on 10 December 2026 at 10:30am View registration R26ER5000500001PA'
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
                    currentOrsId: '007',
                    newOrsId: '002'
                  }
                ]
              }
            }
          }
        }
      ])
      expect(textsOf($, '[data-testid="changes"] tbody tr')).toEqual([
        '2027 APP-1 Before fix 4 Bengal Steelworks 007 002'
      ])
      expect(textsOf($, '[data-testid="outcome"] tbody tr')).toEqual([
        '007 002 corrected 2027'
      ])
      expect($('[data-testid="warnings"]')).toHaveLength(0)
      expect($('[data-testid="apply"]')).toHaveLength(1)
    })

    test('Should show the problems the registration service finds on sites the changes do not touch', async () => {
      stubBackend({
        preview: () =>
          previewOf({
            ...steelPreview,
            warnings: [
              {
                code: 'duplicate_ors_id',
                detail: 'Two sites hold 005',
                orsIds: ['005', '006']
              },
              { code: 'no_ors_id' }
            ]
          })
      })

      const { $ } = await getPage(registrationPath('R26ER5000490001ST'))

      expect(textsOf($, '[data-testid="warnings"] li')).toEqual([
        'Two sites hold 005: 005, 006',
        'no_ors_id'
      ])
      expect($('[data-testid="apply"]')).toHaveLength(1)
    })

    test('Should name a copy with no application reference by its year alone', async () => {
      const writes = stubBackend()

      const { $ } = await getPage(registrationPath('R26ER5000500001PA'))

      expect(writes[0].body).toMatchObject({
        data: {
          attributes: {
            changes: [
              {
                copy: { year: 2027, siteId: 2 },
                currentOrsId: '008',
                newOrsId: '003'
              }
            ]
          }
        }
      })
      expect(textsOf($, '[data-testid="changes"] tbody tr')).toEqual([
        '2027 Before fix 2 Andes Paper 008 003'
      ])
    })

    test('Should show a copy with no ORS ID yet, and one that gets a new ORS ID', async () => {
      const writes = stubBackend({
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
          previewOf({
            pairs: [
              {
                from: '002',
                to: '011',
                outcome: 'generated',
                years: [2026, 2027]
              }
            ],
            warnings: []
          })
      })

      const { $ } = await getPage(registrationPath('R26ER5000490001ST'))

      expect(writes[0].body).toMatchObject({
        data: {
          attributes: {
            changes: [
              { copy: { siteId: 4 }, currentOrsId: null, newOrsId: '002' },
              { copy: { siteId: 5 }, currentOrsId: '002', newOrsId: null }
            ]
          }
        }
      })
      expect(textsOf($, '[data-testid="changes"] tbody tr')).toEqual([
        '2027 APP-1 Before fix 4 Bengal Steelworks 002',
        '2027 APP-1 Before fix 5 002 A new one'
      ])
      expect(textsOf($, '[data-testid="outcome"] tbody tr')).toEqual([
        '002 011 generated 2026, 2027'
      ])
    })

    test('Should show when each application was created, marking those created before the registration service fixed its site copy', async () => {
      stubBackend({
        reEx: [reExSites[0]],
        registrationService: [
          copy({
            ...steel,
            orsId: '007',
            siteId: 4,
            applicationCreatedAt: '2026-08-14T09:30:00.000Z'
          }),
          copy({
            ...steel,
            orsId: '002',
            siteId: 5,
            overseasReprocessorName: 'Volga Fibres',
            addressLine1: '5 Quay Road',
            applicationCreatedAt: '2026-10-09T14:05:00.000Z'
          })
        ]
      })

      const { $ } = await getPage(registrationPath('R26ER5000490001ST'))

      expect(textsOf($, '[data-testid="changes"] tbody tr')).toEqual([
        '2027 APP-1 14 August 2026 at 9:30am Before fix 4 Bengal Steelworks 007 002',
        '2027 APP-1 9 October 2026 at 2:05pm 5 Volga Fibres 002 A new one'
      ])
      expect(textsOf($, '[data-testid="changes"] tbody tr .govuk-tag')).toEqual(
        ['Before fix']
      )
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

    test('Should say when the changes would change nothing, and offer no apply', async () => {
      stubBackend({
        preview: () =>
          previewOf({
            pairs: [
              { from: '007', to: '007', outcome: 'generated', years: [2027] }
            ],
            warnings: []
          })
      })

      const { $ } = await getPage(registrationPath('R26ER5000490001ST'))

      expect(textsOf($, '[data-testid="unchanged"]')).toEqual([
        'The registration service says every site would keep the ORS ID it has, so applying the changes would do nothing.'
      ])
      expect($('[data-testid="apply"]')).toHaveLength(0)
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

    test('Should say who applied a registration’s changes and when, list its sites as one read of it finds them, and offer no preview or apply', async () => {
      let sites = registrationServiceSites
      const writes = stubBackend({
        registrationService: () => sites,
        corrections: [paperCorrection]
      })
      await getPage(listPath)
      sites = [
        registrationServiceSites[0],
        copy({
          ...paper,
          orsId: '003',
          siteId: 2,
          applicationReference: null,
          overseasReprocessorName: 'Andes Paper'
        }),
        copy({
          ...paper,
          year: 2028,
          applicationReference: 'APP-9',
          orsId: '009',
          siteId: 5,
          overseasReprocessorName: 'Nile Pulp'
        }),
        copy({
          ...paper,
          year: 2028,
          applicationReference: 'APP-9',
          orsId: null,
          siteId: 6,
          overseasReprocessorName: null
        })
      ]

      const { $, statusCode } = await getPage(
        registrationPath('R26ER5000500001PA')
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(textsOf($, '[data-testid="applied"]')).toEqual([
        'Ann Maintainer applied the changes on 10 December 2026 at 10:30am.'
      ])
      expect(textsOf($, '[data-testid="sites"] tbody tr')).toEqual([
        '2027 2 Andes Paper 003',
        '2028 APP-9 5 Nile Pulp 009',
        '2028 APP-9 6'
      ])
      expect(registrationServiceReads).toEqual(['all', 'R26ER5000500001PA'])
      expect($('[data-testid="apply"]')).toHaveLength(0)
      expect($('[data-testid="send-again"]')).toHaveLength(0)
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
                    currentOrsId: '007',
                    newOrsId: '002'
                  }
                ]
              }
            }
          }
        }
      ])
    })

    test('Should show on the list what the registration service said beyond the changes, once', async () => {
      stubBackend({
        apply: () =>
          appliedOf({
            ...appliedAnswer,
            warnings: [
              {
                code: 'duplicate_ors_id',
                detail: 'Two sites hold 005',
                orsIds: ['005']
              },
              { code: 'missing_address' }
            ],
            applications: [
              {
                year: 2027,
                applicationReference: 'APP-1',
                accreditationNumber: 'A27ER5000490001ST'
              },
              { year: 2028 }
            ]
          })
      })
      const { headers, cookie } = await apply('R26ER5000490001ST')
      stubBackend({
        corrections: [
          {
            ...paperCorrection,
            organisationNumber: '500049',
            registrationNumber: 'R26ER5000490001ST'
          }
        ]
      })
      /** @param {string} cookies */
      const listWith = async (cookies) => {
        const response = await server.inject({
          method: 'GET',
          url: `${listPath}?applied=R26ER5000490001ST`,
          auth,
          headers: { cookie: cookies }
        })
        return {
          $: cheerio.load(response.result),
          cookies: cookiesAfter(cookies, response.headers)
        }
      }

      const first = await listWith(cookiesAfter(cookie, headers))
      const second = await listWith(first.cookies)

      expect(textsOf(first.$, '[data-testid="applied-warnings"] li')).toEqual([
        'Two sites hold 005: 005',
        'missing_address'
      ])
      expect(
        textsOf(first.$, '[data-testid="applied-applications"] li')
      ).toEqual(['2027, APP-1, A27ER5000490001ST', '2028'])
      expect(second.$('[data-testid="applied-warnings"]')).toHaveLength(0)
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

    test('Should say the outcome is not known when the registration service fails, offering to find it out', async () => {
      stubBackend({
        apply: () =>
          refusal(502, [
            {
              code: 'registration-service-failed',
              title: 'The registration service did not answer as it should',
              detail:
                'Whether it corrected the ORS IDs is not known. Send the same changes again to find out.'
            }
          ])
      })

      const { $ } = await apply('R26ER5000490001ST')

      expect(textsOf($, '.govuk-error-summary__list li')).toEqual([
        'Whether the ORS ID changes were applied is not known. Send them again to find out.'
      ])
      expect(textsOf($, '[data-testid="again"]')).toEqual([
        'Find out whether they were applied'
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

    test('Should read the registration’s sites again first, and apply nothing where its changes are applied already', async () => {
      let sites = registrationServiceSites
      stubBackend({ registrationService: () => sites })
      const previewed = await previewedOf('R26ER5000490001ST')
      sites = sitesWithSteelApplied
      const writes = stubBackend({
        registrationService: () => sites,
        corrections: [steelCorrection]
      })

      const { statusCode, headers } = await apply(
        'R26ER5000490001ST',
        previewed
      )

      expect(statusCode).toBe(statusCodes.found)
      expect(headers.location).toBe(registrationPath('R26ER5000490001ST'))
      expect(writes).toEqual([])
    })

    test('Should go to the page of a registration applied whose changes are gone, applying nothing', async () => {
      const writes = stubBackend({
        reEx: [reExSites[0]],
        corrections: [paperCorrection]
      })

      const { statusCode, headers } = await apply(
        'R26ER5000500001PA',
        'a fingerprint'
      )

      expect(statusCode).toBe(statusCodes.found)
      expect(headers.location).toBe(registrationPath('R26ER5000500001PA'))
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
      ).toEqual([
        [
          {
            copy: { year: 2027, siteId: 4 },
            currentOrsId: '007',
            newOrsId: '002'
          }
        ]
      ])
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
        'Whether the ORS ID changes were applied is not known. Send them again to find out.'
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
    test('Should show it on the list, with who sent its changes and when, offering to send them again', async () => {
      stubBackend({ corrections: [paperPending] })

      const { $ } = await getPage(listPath)

      expect(textsOf($, '[data-testid="registrations"] tbody tr').at(1)).toBe(
        'R26ER5000500001PA 500050 2 Outcome not known: sent by Ann Maintainer on 10 December 2026 at 10:30am Send again registration R26ER5000500001PA'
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

    test('Should show the changes sent, offering to send them again, and preview nothing', async () => {
      const writes = stubBackend({ corrections: [paperPending] })

      const { $ } = await getPage(registrationPath('R26ER5000500001PA'))

      expect(textsOf($, '[data-testid="sent"]')).toEqual([
        'Ann Maintainer sent the changes to the registration service on 10 December 2026 at 10:30am. It did not say whether it applied them.'
      ])
      expect(textsOf($, '[data-testid="changes"] tbody tr')).toEqual([
        '2027 2 008 003',
        '2027 APP-2 5 009 A new one'
      ])
      expect(
        $('[data-testid="send-again"]').closest('form').attr('action')
      ).toBe(`${registrationPath('R26ER5000500001PA')}/send-again`)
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

      expect($('[data-testid="send-again"]')).toHaveLength(1)
    })
  })

  describe('sending the changes again', () => {
    test('Should send the changes recorded, then go back to the list saying they are applied', async () => {
      const writes = stubBackend({ corrections: [paperPending] })

      const { statusCode, headers } = await sendAgain('R26ER5000500001PA')

      expect(statusCode).toBe(statusCodes.found)
      expect(headers.location).toBe(`${listPath}?applied=R26ER5000500001PA`)
      expect(appliesIn(writes)).toEqual([
        {
          path: '/ors-id-corrections',
          body: {
            data: {
              type: 'orsIdCorrections',
              attributes: {
                organisationNumber: '500050',
                registrationNumber: 'R26ER5000500001PA',
                changes: paperPending.changes
              }
            }
          }
        }
      ])
      expect(registrationServiceReads).toEqual(['all', 'R26ER5000500001PA'])
    })

    test('Should give the registration service’s refusal, naming the site, and offer to send them again', async () => {
      stubBackend({
        corrections: [paperPending],
        apply: () =>
          refusal(422, [
            {
              code: 'registration-service-refused',
              title: 'The registration service refused the correction',
              detail: 'stale_ors_id: No site holds 009 (009)',
              source: { pointer: '/data/attributes/changes/1' }
            }
          ])
      })

      const { $ } = await sendAgain('R26ER5000500001PA')

      expect(textsOf($, '.govuk-error-summary__list li')).toEqual([
        'The registration service refused the changes: stale_ors_id: No site holds 009 (009) (site 5 in 2027)'
      ])
      expect($('[data-testid="send-again"]')).toHaveLength(1)
    })

    test('Should say the outcome is still not known when the registration service fails again', async () => {
      stubBackend({
        corrections: [paperPending],
        apply: () =>
          refusal(502, [
            {
              code: 'registration-service-failed',
              title: 'The registration service did not answer as it should'
            }
          ])
      })

      const { $ } = await sendAgain('R26ER5000500001PA')

      expect(textsOf($, '.govuk-error-summary__list li')).toEqual([
        'The registration service did not answer, so whether the changes were applied is still not known. Please try again.'
      ])
      expect($('[data-testid="send-again"]')).toHaveLength(1)
    })

    test('Should go back to the list for a registration whose outcome is known, sending nothing', async () => {
      const writes = stubBackend({ corrections: [paperCorrection] })

      const { statusCode, headers } = await sendAgain('R26ER5000500001PA')

      expect(statusCode).toBe(statusCodes.found)
      expect(headers.location).toBe(listPath)
      expect(writes).toEqual([])
    })

    test('Should say so when the registrations cannot be read', async () => {
      stubBackend({ corrections: [paperPending] })
      const { cookie, crumb } = await getCsrfToken(server, listPath, auth)
      stubBackend({ corrections: statusCodes.internalServerError })

      const { result } = await server.inject({
        method: 'POST',
        url: `${registrationPath('R26ER5000500001PA')}/send-again`,
        auth,
        headers: { cookie },
        payload: { crumb }
      })

      expect(
        textsOf(cheerio.load(result), '.govuk-error-summary__list li')
      ).toEqual(['The ORS ID changes could not be read. Please try again.'])
    })
  })

  describe('the pages straight after an apply', () => {
    /**
     * Fills the cache with the registration service's sites, then applies
     * the steel registration's change, after which the registration service
     * holds its copy under the 2026 ORS ID.
     *
     * @param {object} [answers]
     */
    const readThenApply = async (answers) => {
      let sites = registrationServiceSites
      const applied = sitesWithSteelApplied
      /** @param {object} [answers] */
      const stub = (answers) =>
        stubBackend({
          registrationService: () => sites,
          apply: () => {
            sites = applied
            return appliedOf()
          },
          ...answers
        })
      stub(answers)
      await getPage(listPath)
      await apply('R26ER5000490001ST')
      stub({ ...answers, corrections: [steelCorrection] })
    }

    test('Should show the registration applied with nothing still to apply, reading only that registration again', async () => {
      await readThenApply()

      const { $ } = await getPage(listPath)

      expect(textsOf($, '[data-testid="registrations"] tbody tr').at(0)).toBe(
        'R26ER5000490001ST 500049 1 Applied by Ann Maintainer on 10 December 2026 at 10:30am View registration R26ER5000490001ST'
      )
      expect(registrationServiceReads).toEqual([
        'all',
        'R26ER5000490001ST',
        'R26ER5000490001ST',
        'R26ER5000490001ST'
      ])
    })

    test('Should no longer show the site on the matching page as numbered differently', async () => {
      await readThenApply()
      mswServer.use(
        http.get(`${backendUrl}/waste-records/years`, () =>
          HttpResponse.json({ years: [{ year: 2026 }] })
        )
      )

      const { $ } = await getPage('/overseas-sites/matches?year=2026')

      expect(
        textsOf($, '[data-testid="different-number"] tbody tr').join()
      ).not.toContain('R26ER5000490001ST')
      expect(registrationServiceReads).toEqual([
        'all',
        'R26ER5000490001ST',
        'R26ER5000490001ST',
        'R26ER5000490001ST'
      ])
    })

    test('Should take only that registration’s sites from an answer that carries others', async () => {
      await readThenApply({ registrationFilterIgnored: true })

      const { $ } = await getPage(listPath)

      expect(textsOf($, '[data-testid="registrations"] tbody tr')).toEqual([
        'R26ER5000490001ST 500049 1 Applied by Ann Maintainer on 10 December 2026 at 10:30am View registration R26ER5000490001ST',
        'R26ER5000500001PA 500050 1 Not applied Preview registration R26ER5000500001PA'
      ])
    })

    test('Should keep the read it has when the registration cannot be read again', async () => {
      let refreshes = 0
      stubBackend()
      await getPage(listPath)
      const previewed = await previewedOf('R26ER5000490001ST')
      mswServer.use(
        http.get(
          `${backendUrl}/v1/admin/registration-service/overseas-sites`,
          () => {
            refreshes++
            return refreshes === 1
              ? HttpResponse.json({ rows: registrationServiceSites })
              : new HttpResponse(null, { status: statusCodes.badGateway })
          }
        )
      )

      const { statusCode, headers } = await apply(
        'R26ER5000490001ST',
        previewed
      )

      expect(statusCode).toBe(statusCodes.found)
      expect(headers.location).toBe(`${listPath}?applied=R26ER5000490001ST`)
      expect(refreshes).toBe(2)
    })
  })

  describe('a registration’s page', () => {
    /**
     * Fills the cache with the registration service's sites, after which the
     * registration service holds the steel registration's sites as given.
     *
     * @param {RegistrationServiceSiteRow[]} steelSites
     * @param {object} [answers]
     */
    const readThenChange = async (steelSites, answers) => {
      let sites = registrationServiceSites
      stubBackend({ registrationService: () => sites })
      await getPage(listPath)
      sites = [...steelSites, registrationServiceSites[1]]
      stubBackend({ registrationService: () => sites, ...answers })
    }

    test('Should read only that registration again, and show its changes as that read finds them', async () => {
      await readThenChange([copy({ ...steel, orsId: '009', siteId: 4 })])

      const { $ } = await getPage(registrationPath('R26ER5000490001ST'))

      expect(textsOf($, '[data-testid="changes"] tbody tr')).toEqual([
        '2027 APP-1 Before fix 4 Bengal Steelworks 009 002'
      ])
      expect(registrationServiceReads).toEqual(['all', 'R26ER5000490001ST'])
    })

    test('Should hold what that read finds, so the list shows a registration applied elsewhere as applied', async () => {
      await readThenChange([copy({ ...steel, orsId: '002', siteId: 4 })], {
        corrections: [steelCorrection]
      })

      await getPage(registrationPath('R26ER5000490001ST'))
      const { $ } = await getPage(listPath)

      expect(textsOf($, '[data-testid="registrations"] tbody tr').at(0)).toBe(
        'R26ER5000490001ST 500049 1 Applied by Ann Maintainer on 10 December 2026 at 10:30am View registration R26ER5000490001ST'
      )
    })

    test('Should say the ORS ID changes cannot be read when that registration cannot be read again', async () => {
      stubBackend()
      await getPage(listPath)
      mswServer.use(
        http.get(
          `${backendUrl}/v1/admin/registration-service/overseas-sites`,
          () => new HttpResponse(null, { status: statusCodes.badGateway })
        )
      )

      const { $ } = await getPage(registrationPath('R26ER5000490001ST'))

      expect(textsOf($, '.govuk-error-summary__list li')).toEqual([
        'The ORS ID changes could not be read. Please try again.'
      ])
    })
  })

  describe('a registration applied that still has changes', () => {
    /** @type {Correction} */
    const appliedEarlier = {
      ...paperCorrection,
      changes: [
        {
          copy: { year: 2027, applicationReference: 'APP-2', siteId: 5 },
          currentOrsId: '009',
          newOrsId: '010'
        }
      ]
    }

    const previewOfTheRest = () =>
      previewOf({
        pairs: [
          { from: '008', to: '003', outcome: 'corrected', years: [2027] }
        ],
        warnings: []
      })

    test('Should say on the list how many remain, offering to preview them', async () => {
      stubBackend({ corrections: [appliedEarlier] })

      const { $ } = await getPage(listPath)

      expect(textsOf($, '[data-testid="registrations"] tbody tr').at(1)).toBe(
        'R26ER5000500001PA 500050 1 Applied by Ann Maintainer on 10 December 2026 at 10:30am. Changes still to apply: 1 Preview registration R26ER5000500001PA'
      )
    })

    test('Should say on its page who applied changes earlier and when, and offer to apply the ones left', async () => {
      const writes = stubBackend({
        corrections: [appliedEarlier],
        preview: previewOfTheRest
      })

      const { $ } = await getPage(registrationPath('R26ER5000500001PA'))

      expect(textsOf($, '[data-testid="applied-earlier"]')).toEqual([
        'Ann Maintainer applied changes to this registration on 10 December 2026 at 10:30am. These changes are still to apply.'
      ])
      expect(textsOf($, '[data-testid="changes"] tbody tr')).toEqual([
        '2027 Before fix 2 Andes Paper 008 003'
      ])
      expect(textsOf($, '[data-testid="outcome"] tbody tr')).toEqual([
        '008 003 corrected 2027'
      ])
      expect($('[data-testid="apply"]')).toHaveLength(1)
      expect(writes.map(({ path }) => path)).toEqual([
        '/ors-id-correction-previews'
      ])
    })

    test('Should apply the changes left', async () => {
      const writes = stubBackend({
        corrections: [appliedEarlier],
        preview: previewOfTheRest
      })

      const { statusCode, headers } = await apply('R26ER5000500001PA')

      expect(statusCode).toBe(statusCodes.found)
      expect(headers.location).toBe(`${listPath}?applied=R26ER5000500001PA`)
      expect(
        appliesIn(writes).map(({ body }) => body.data.attributes.changes)
      ).toEqual([
        [
          {
            copy: { year: 2027, siteId: 2 },
            currentOrsId: '008',
            newOrsId: '003'
          }
        ]
      ])
    })

    test('Should apply the same change again for a site that an earlier apply left on a 2026 site’s ORS ID', async () => {
      const newMill = {
        ...steel,
        siteId: 5,
        overseasReprocessorName: 'New Mill',
        addressLine1: '7 Example Road'
      }
      /** @param {string} orsId */
      const sitesWithNewMillOn = (orsId) => [
        copy({ ...steel, orsId: '002', siteId: 4 }),
        copy({ ...newMill, orsId })
      ]
      /** @type {Correction} */
      const newMillCorrection = {
        ...steelCorrection,
        changes: [
          {
            copy: { year: 2027, applicationReference: 'APP-1', siteId: 5 },
            currentOrsId: '002',
            newOrsId: null
          }
        ]
      }
      let sites = sitesWithNewMillOn('002')
      const writes = stubBackend({
        reEx: [reExSites[0]],
        registrationService: () => sites,
        corrections: [newMillCorrection],
        preview: () =>
          previewOf({
            pairs: [
              { from: '002', to: '003', outcome: 'corrected', years: [2027] }
            ],
            warnings: []
          }),
        apply: () => {
          sites = sitesWithNewMillOn('003')
          return appliedOf()
        }
      })

      const { $: before } = await getPage(listPath)
      await apply('R26ER5000490001ST')
      const { $: after } = await getPage(listPath)

      expect(textsOf(before, '[data-testid="registrations"] tbody tr')).toEqual(
        [
          'R26ER5000490001ST 500049 1 Applied by Ann Maintainer on 10 December 2026 at 10:30am. Changes still to apply: 1 Preview registration R26ER5000490001ST'
        ]
      )
      expect(
        appliesIn(writes).map(({ body }) => body.data.attributes.changes)
      ).toEqual([newMillCorrection.changes])
      expect(textsOf(after, '[data-testid="registrations"] tbody tr')).toEqual([
        'R26ER5000490001ST 500049 1 Applied by Ann Maintainer on 10 December 2026 at 10:30am View registration R26ER5000490001ST'
      ])
    })

    test('Should still say who applied changes earlier when the ones left are refused', async () => {
      stubBackend({
        corrections: [appliedEarlier],
        preview: previewOfTheRest,
        apply: () =>
          new HttpResponse(null, { status: statusCodes.unprocessableEntity })
      })

      const { $ } = await apply('R26ER5000500001PA')

      expect(textsOf($, '.govuk-error-summary__list li')).toEqual([
        'The registration service refused the changes.'
      ])
      expect($('[data-testid="applied-earlier"]')).toHaveLength(1)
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
        'R26ER5000500001PA 500050 1 Applied by Ann Maintainer on 10 December 2026 at 10:30am View registration R26ER5000500001PA'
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
