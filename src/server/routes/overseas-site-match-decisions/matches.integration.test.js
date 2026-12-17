import * as cheerio from 'cheerio'
import { vi } from 'vitest'

import { config } from '#config/config.js'
import { statusCodes } from '#server/common/constants/status-codes.js'
import { getUserSession } from '#server/common/helpers/auth/get-user-session.js'
import { mockUserSession } from '#server/common/test-helpers/fixtures.js'
import { decisionOn, flagOn } from './test-helpers/site-match-decisions.js'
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

const registration = {
  orgId: 500049,
  registrationNumber: 'R26ER5000490001ST',
  packagingWasteCategory: 'steel'
}

/**
 * @import { OverseasSiteRow } from '#server/routes/ors-upload/overseas-sites-csv.js'
 * @import { RegistrationServiceSiteRow } from './controller.registration-service-download.js'
 * @import { SiteMatchDecision } from './site-match-decisions.js'
 * @import { InvestigationFlag } from './site-match-decisions.js'
 * @import { AppliedSite } from './ors-id-corrections.js'
 */

/**
 * @param {string} orsId
 * @param {string} name
 * @param {string} line1
 * @returns {OverseasSiteRow}
 */
const reExSite = (orsId, name, line1) => ({
  ...registration,
  accreditationNumber: 'A26ER5000490001ST',
  orsId,
  destinationCountry: 'India',
  overseasReprocessorName: name,
  addressLine1: line1,
  addressLine2: null,
  cityOrTown: 'Kolkata',
  stateProvinceOrRegion: null,
  postcode: '700001',
  coordinates: null,
  validFrom: '2026-01-01T00:00:00.000Z'
})

/**
 * @param {string | null} orsId
 * @param {string} name
 * @param {string} line1
 * @param {Partial<RegistrationServiceSiteRow>} [application]
 * @returns {RegistrationServiceSiteRow}
 */
const registrationServiceSite = (orsId, name, line1, application = {}) => ({
  ...registration,
  year: 2027,
  applicationReference: 'APP-1',
  applicationStatus: 'Approved',
  accreditationNumber: null,
  siteId: 1,
  orsId,
  selected: true,
  overseasReprocessorName: name,
  formattedAddress: null,
  destinationCountry: 'India',
  addressLine1: line1,
  addressLine2: null,
  cityOrTown: 'Kolkata',
  coordinates: null,
  ...application
})

/**
 * Sites that fill every group on the page
 * @type {{ reEx: OverseasSiteRow[], registrationService: RegistrationServiceSiteRow[] }}
 */
const sitesInEveryGroup = {
  reEx: [
    reExSite('001', 'Bengal Steelworks', '12 Mill Road'),
    reExSite('002', 'Ganges Metals', '3 River Street'),
    reExSite('003', 'Indus Recycling', '4 Port Lane'),
    reExSite('004', 'Andes Paper', '1 Calle Uno'),
    reExSite('005', 'Kaveri Plastics', '8 Canal Road'),
    reExSite('006', 'Mekong Glass', '6 Bay Road')
  ],
  registrationService: [
    registrationServiceSite('001', 'Bengal Steelworks', '12 Mill Road'),
    registrationServiceSite('007', 'Ganges Metals', '3 River Street'),
    registrationServiceSite('002', 'Volga Fibres', '5 Quay Road'),
    registrationServiceSite('008', 'Mekong Glass', '6 Bay Road'),
    registrationServiceSite('003', 'Delta Steel', '9 Dock Road', {
      applicationStatus: 'Started',
      selected: false
    }),
    registrationServiceSite(null, 'Andes Paper', '1 Calle Uno', {
      applicationStatus: 'Submitted'
    }),
    registrationServiceSite('009', 'Kaveri Plastics', '10 Canal Road'),
    registrationServiceSite(null, 'Yangtze Paper', '2 Hill Road')
  ]
}

describe('overseas sites matches integration', () => {
  const backendUrl = config.get('eprBackendUrl')
  const pagePath = '/overseas-sites/matches'
  let server
  /** @type {string[]} the organisation numbers of the operators read */
  let operatorReads = []
  let registrationServiceReads = 0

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
    vi.useRealTimers()
    registrationServiceSitesCache.clear()
    operatorReads = []
    registrationServiceReads = 0
  })

  /**
   * @param {{
   *   reEx?: OverseasSiteRow[] | number,
   *   registrationService?: RegistrationServiceSiteRow[] | number,
   *   decisions?: SiteMatchDecision[] | number,
   *   flags?: InvestigationFlag[],
   *   applied?: AppliedSite[],
   *   operatorNames?: Record<string, string>
   * }} answers - a number answers that request with that status, flags and
   *   applied sites are listed among the decisions, and an operator not named
   *   is not found
   */
  const stubBackend = ({
    reEx = [],
    registrationService = [],
    decisions = [],
    flags = [],
    applied = [],
    operatorNames = { [registration.orgId]: 'Made Up Exports Ltd' }
  }) => {
    /** @type {string[]} */
    const reExQueries = []
    const recorded = Array.isArray(decisions)
      ? [...decisions, ...flags, ...applied]
      : decisions
    mswServer.use(
      http.get(`${backendUrl}/v1/admin/overseas-sites`, ({ request }) => {
        reExQueries.push(new URL(request.url).search)
        return Array.isArray(reEx)
          ? HttpResponse.json({ rows: reEx, pagination: {} })
          : new HttpResponse(null, { status: reEx })
      }),
      http.get(
        `${backendUrl}/v1/admin/registration-service/overseas-sites`,
        () => {
          registrationServiceReads += 1
          return Array.isArray(registrationService)
            ? HttpResponse.json({ rows: registrationService })
            : new HttpResponse(null, { status: registrationService })
        }
      ),
      http.get(`${backendUrl}/overseas-site-match-decisions`, () =>
        Array.isArray(recorded)
          ? HttpResponse.json(
              {
                data: recorded.map((attributes) => ({
                  type: 'overseasSiteMatchDecisions',
                  id: `${attributes.organisationNumber}/${attributes.registrationNumber}/${attributes.orsId}`,
                  links: {
                    self: `/organisations/${attributes.organisationNumber}/registrations/${attributes.registrationNumber}/overseas-sites/${attributes.orsId}/match-decision`
                  },
                  attributes
                })),
                links: { self: '/overseas-site-match-decisions' }
              },
              { headers: { 'content-type': 'application/vnd.api+json' } }
            )
          : new HttpResponse(null, { status: recorded })
      ),
      http.get(`${backendUrl}/organisations`, ({ request }) => {
        const organisationNumber =
          new URL(request.url).searchParams.get('organisationNumber') ?? ''
        operatorReads.push(organisationNumber)
        const items = Object.hasOwn(operatorNames, organisationNumber)
          ? [
              {
                organisationNumber,
                name: operatorNames[organisationNumber],
                registrations: {}
              }
            ]
          : []
        return HttpResponse.json({
          items,
          page: 1,
          pageSize: 1,
          totalItems: items.length,
          totalPages: items.length
        })
      })
    )
    return reExQueries
  }

  const getPage = async (year = '2026') => {
    const { result, statusCode } = await server.inject({
      method: 'GET',
      url: `${pagePath}?year=${year}`,
      auth: { strategy: 'session', credentials: mockUserSession }
    })
    return { $: cheerio.load(result), statusCode }
  }

  /**
   * The text of some markup, with a bullet before each difference so they read
   * apart.
   *
   * @param {string | null} html
   */
  const textOf = (html) => {
    const $ = cheerio.load(html ?? '', null, false)
    $('.app-site-differences li').prepend(' • ')
    return $.root().text().trim()
  }

  /**
   * @param {cheerio.CheerioAPI} $
   * @param {string} testId
   */
  const tableRows = ($, testId) =>
    $(`[data-testid="${testId}"] tbody tr`)
      .toArray()
      .map((row) =>
        $(row)
          .find('td')
          .toArray()
          .map((cell) => textOf($(cell).html()))
      )

  /**
   * The link in the last cell of each row, as its text and address, or null
   * where the row has none.
   *
   * @param {cheerio.CheerioAPI} $
   * @param {string} testId
   */
  const actionsOf = ($, testId) =>
    $(`[data-testid="${testId}"] tbody tr`)
      .toArray()
      .map((row) => {
        const link = $(row).find('td').last().find('a')
        return link.length
          ? { text: link.text().trim(), href: link.attr('href') }
          : null
      })

  /**
   * @param {cheerio.CheerioAPI} $
   * @param {string} testId
   */
  const lastHeadingOf = ($, testId) =>
    $(`[data-testid="${testId}"] thead th`).last().text().trim()

  test('Should return unauthorised when the user is not signed in', async () => {
    vi.mocked(getUserSession).mockResolvedValue(null)

    const { statusCode } = await server.inject({ method: 'GET', url: pagePath })

    expect(statusCode).toBe(statusCodes.unauthorised)
  })

  test('Should show every group of matched and unmatched sites', async () => {
    const reExQueries = stubBackend(sitesInEveryGroup)

    const { $, statusCode } = await getPage()

    expect(statusCode).toBe(statusCodes.ok)
    expect(reExQueries).toEqual(['?year=2026&all=true'])
    expect($('h1').text()).toBe(
      'Overseas reprocessing sites matched with the registration service'
    )
    expect(tableRows($, 'same-number')).toEqual([
      [
        '500049',
        'R26ER5000490001ST',
        '001',
        'Bengal Steelworks',
        'India',
        '12 Mill Road',
        '2027 Approved, ORS ID 001',
        '-',
        ''
      ]
    ])
    expect(tableRows($, 'different-number')).toEqual([
      [
        '500049',
        'R26ER5000490001ST',
        '002',
        '007',
        'Ganges Metals',
        'India',
        '3 River Street',
        '2027 Approved, ORS ID 007',
        'Clash: Volga Fibres, 5 Quay Road (keeps it)',
        '-',
        ''
      ],
      [
        '500049',
        'R26ER5000490001ST',
        '004',
        'None',
        'Andes Paper',
        'India',
        '1 Calle Uno',
        '2027 Submitted, ORS ID None',
        '-',
        '-',
        ''
      ],
      [
        '500049',
        'R26ER5000490001ST',
        '006',
        '008',
        'Mekong Glass',
        'India',
        '6 Bay Road',
        '2027 Approved, ORS ID 008',
        '-',
        '-',
        ''
      ]
    ])
    expect(tableRows($, 're-ex-only')).toEqual([
      [
        '500049',
        'R26ER5000490001ST',
        '003',
        'Indus Recycling',
        'India',
        '4 Port Lane',
        'Check: ORS ID 003, Delta Steel, 9 Dock Road (has held ORS ID 003) • Name: −re-ex has Indus Recycling +registration service has Delta Steel • Address line 1: −re-ex has 4 Port Lane +registration service has 9 Dock Road',
        'Check: ORS ID 003 also held by Delta Steel, 9 Dock Road. A different site, or the same site with differing details?',
        'Decide ORS ID 003 in registration R26ER5000490001ST'
      ],
      [
        '500049',
        'R26ER5000490001ST',
        '005',
        'Kaveri Plastics',
        'India',
        '8 Canal Road',
        'Check: ORS ID 009, Kaveri Plastics, 10 Canal Road (same name) • Address line 1: −re-ex has 8 Canal Road +registration service has 10 Canal Road',
        '-',
        'Decide ORS ID 005 in registration R26ER5000490001ST'
      ]
    ])
    expect(tableRows($, 'registration-service-only')).toEqual([
      [
        '500049',
        'R26ER5000490001ST',
        '002',
        'Volga Fibres',
        'India',
        '5 Quay Road',
        '2027 Approved, ORS ID 002',
        'Check: ORS ID 002, Ganges Metals, 3 River Street (has held ORS ID 002). Already paired with ORS ID 007, Ganges Metals, 3 River Street • Name: −re-ex has Ganges Metals +registration service has Volga Fibres • Address line 1: −re-ex has 3 River Street +registration service has 5 Quay Road',
        'Clash: Ganges Metals, 3 River Street (needs 002)',
        '-'
      ],
      [
        '500049',
        'R26ER5000490001ST',
        '003',
        'Delta Steel',
        'India',
        '9 Dock Road',
        '2027 Started, ORS ID 003 (deselected)',
        'Check: ORS ID 003, Indus Recycling, 4 Port Lane (has held ORS ID 003) • Name: −re-ex has Indus Recycling +registration service has Delta Steel • Address line 1: −re-ex has 4 Port Lane +registration service has 9 Dock Road',
        '-',
        'Check: ORS ID 003 also held by Indus Recycling, 4 Port Lane. A different site, or the same site with differing details?'
      ],
      [
        '500049',
        'R26ER5000490001ST',
        '009',
        'Kaveri Plastics',
        'India',
        '10 Canal Road',
        '2027 Approved, ORS ID 009',
        'Check: ORS ID 005, Kaveri Plastics, 8 Canal Road (same name) • Address line 1: −re-ex has 8 Canal Road +registration service has 10 Canal Road',
        '-',
        '-'
      ],
      [
        '500049',
        'R26ER5000490001ST',
        'Check: None',
        'Yangtze Paper',
        'India',
        '2 Hill Road',
        '2027 Approved, ORS ID None',
        '-',
        '-',
        '-'
      ]
    ])
  })

  test.for([
    {
      when: 'its application was created at a known time',
      createdAt: { applicationCreatedAt: '2026-08-14T09:30:00.000Z' },
      expected: '2027 Approved, ORS ID 001, created 14 August 2026 at 9:30am'
    },
    {
      when: 'its application has no creation time',
      createdAt: { applicationCreatedAt: null },
      expected: '2027 Approved, ORS ID 001'
    },
    {
      when: 'the backend gives no creation time at all',
      createdAt: {},
      expected: '2027 Approved, ORS ID 001'
    }
  ])(
    "Should show when a site's application was created when $when",
    async ({ createdAt, expected }) => {
      stubBackend({
        reEx: [reExSite('001', 'Bengal Steelworks', '12 Mill Road')],
        registrationService: [
          registrationServiceSite(
            '001',
            'Bengal Steelworks',
            '12 Mill Road',
            createdAt
          )
        ]
      })

      const { $ } = await getPage()

      expect(tableRows($, 'same-number').map((row) => row[6])).toEqual([
        expected
      ])
    }
  )

  test("Should show when each of a site's applications was created", async () => {
    stubBackend({
      reEx: [reExSite('001', 'Bengal Steelworks', '12 Mill Road')],
      registrationService: [
        registrationServiceSite('001', 'Bengal Steelworks', '12 Mill Road', {
          accreditationNumber: 'A27ER5000490001ST',
          applicationCreatedAt: '2026-08-14T09:30:00.000Z'
        }),
        registrationServiceSite('001', 'Bengal Steelworks', '12 Mill Road', {
          applicationReference: 'APP-2',
          applicationStatus: 'Started',
          applicationCreatedAt: '2026-09-02T14:05:00.000Z'
        })
      ]
    })

    const { $ } = await getPage()

    expect(tableRows($, 'same-number').map((row) => row[6])).toEqual([
      '2027 Approved, ORS ID 001, created 14 August 2026 at 9:30am; 2027 Started, ORS ID 001, created 2 September 2026 at 2:05pm'
    ])
  })

  test('Should open with every table collapsed under its heading', async () => {
    stubBackend(sitesInEveryGroup)

    const { $ } = await getPage()

    const disclosures = $('details')
      .toArray()
      .map((details) => ({
        open: $(details).attr('open') !== undefined,
        heading: $(details).prevAll('h2, h3').first().text().trim(),
        summary: $(details).find('summary').text().trim(),
        tables: $(details).find('table').length
      }))

    expect(disclosures).toEqual([
      {
        open: false,
        heading: '',
        summary: 'How sites are matched',
        tables: 0
      },
      {
        open: false,
        heading: '',
        summary: 'What the marks mean',
        tables: 0
      },
      {
        open: false,
        heading: 'Same site, same ORS ID (1)',
        summary: 'Show the sites matched with the same ORS ID',
        tables: 1
      },
      {
        open: false,
        heading: 'Same site, different ORS ID (3)',
        summary: 'Show the sites matched with a different ORS ID',
        tables: 1
      },
      {
        open: false,
        heading:
          'In re-ex only (2, 1 sharing an ORS ID with the registration service)',
        summary: 'Show the re-ex sites with no match',
        tables: 1
      },
      {
        open: false,
        heading:
          'In the registration service only (4, 1 sharing an ORS ID with re-ex)',
        summary: 'Show the registration service sites with no match',
        tables: 1
      }
    ])
    expect($('table')).toHaveLength(4)
  })

  test('Should open with a short summary, keeping the rules and the marks in collapsed sections', async () => {
    stubBackend(sitesInEveryGroup)

    const { $ } = await getPage()

    expect($('[data-testid="matching-summary"]').text()).toBe(
      'Two sites in a registration match when their destination country and reprocessor name agree, and each address field and the packaging waste category agree too wherever both sides hold them. The ORS ID plays no part in matching, and decides only which group a pair shows under. Anything marked "Check" needs a person to judge it.'
    )
    expect(
      $('[data-testid="marks"] .govuk-summary-list__key')
        .toArray()
        .map((key) => $(key).text().trim())
    ).toEqual([
      'Decided by …',
      'Check: former name',
      'Check: several candidates',
      'Check: several ORS IDs',
      'Check: None',
      'Check: ORS ID … (a site on the other side)',
      'Check: ORS ID … also held by',
      'Clash',
      'Chain',
      'Swap',
      'Blocked'
    ])
  })

  test('Should ask a person to check a pair whose site could have paired with another', async () => {
    stubBackend({
      reEx: [
        reExSite('001', 'Bengal Steelworks', '12 Mill Road'),
        reExSite('002', 'Bengal Steelworks', '14 Mill Road'),
        reExSite('003', 'Ganges Metals', '3 River Street')
      ],
      registrationService: [
        registrationServiceSite('001', 'Bengal Steelworks', ''),
        registrationServiceSite('005', 'Bengal Steelworks', '14 Mill Road'),
        registrationServiceSite('003', 'Ganges Metals', '3 River Street')
      ]
    })

    const { $ } = await getPage()

    expect(
      tableRows($, 'same-number').map((row) => [row[2], row.at(-2)])
    ).toEqual([
      ['001', 'Check: several candidates'],
      ['003', '-']
    ])
    expect(
      tableRows($, 'different-number').map((row) => [row[2], row.at(-2)])
    ).toEqual([['002', 'Check: several candidates']])
  })

  test('Should mark a pair made on a former name, alongside any other mark', async () => {
    stubBackend({
      reEx: [
        reExSite(
          '001',
          'Acme Recycling (formerly Bengal Steelworks)',
          '12 Mill Road'
        ),
        reExSite(
          '003',
          'Ganges Metals (formerly Indus Recycling)',
          '3 River Street'
        )
      ],
      registrationService: [
        registrationServiceSite('001', 'Bengal Steelworks', ''),
        registrationServiceSite('005', 'Bengal Steelworks', '12 Mill Road'),
        registrationServiceSite('003', 'Indus Recycling', '3 River Street')
      ]
    })

    const { $ } = await getPage()

    expect(
      tableRows($, 'same-number').map((row) => [row[2], row.at(-2)])
    ).toEqual([
      ['001', 'Check: several candidates, former name'],
      ['003', 'Check: former name']
    ])
  })

  test('Should say a near match shares only a former name', async () => {
    stubBackend({
      reEx: [
        reExSite(
          '003',
          'Ganges Metals (formerly Indus Recycling)',
          '3 River Street'
        )
      ],
      registrationService: [
        registrationServiceSite('003', 'Indus Recycling', '', {
          cityOrTown: null
        })
      ]
    })

    const { $ } = await getPage()

    expect(tableRows($, 're-ex-only').map((row) => row.at(-3))).toEqual([
      'Check: ORS ID 003, Indus Recycling, - (same former name) • Address line 1: −re-ex has 3 River Street +registration service has blank • Town: −re-ex has Kolkata +registration service has blank • Former name only, with no agreeing address line 1 or town'
    ])
  })

  test('Should say a near match shares only a former name without repeating a differing address line 1 or town', async () => {
    stubBackend({
      reEx: [
        reExSite(
          '003',
          'Ganges Metals (formerly Indus Recycling)',
          '3 River Street'
        )
      ],
      registrationService: [
        registrationServiceSite('003', 'Indus Recycling', '4 Port Lane', {
          cityOrTown: 'Mumbai'
        })
      ]
    })

    const { $ } = await getPage()

    expect(tableRows($, 're-ex-only').map((row) => row.at(-3))).toEqual([
      'Check: ORS ID 003, Indus Recycling, 4 Port Lane (same former name) • Address line 1: −re-ex has 3 River Street +registration service has 4 Port Lane • Town: −re-ex has Kolkata +registration service has Mumbai • Former name only, with no agreeing address line 1 or town'
    ])
  })

  test('Should list each candidate on its own line, naming the site a candidate is already paired with', async () => {
    stubBackend({
      reEx: [
        reExSite('001', 'Bengal Steelworks', '12 Mill Road'),
        reExSite('002', 'Bengal Steelworks', '12 Mill Road')
      ],
      registrationService: [
        registrationServiceSite('002', 'Bengal Steelworks', '12 Mill Road'),
        registrationServiceSite('001', 'Bengal <Steel>', '12 Mill Road', {
          siteId: 2,
          cityOrTown: 'Howrah'
        })
      ]
    })

    const { $ } = await getPage()

    expect(
      $('[data-testid="re-ex-only"] tbody td > ul > li')
        .toArray()
        .map((item) => textOf($(item).html()))
    ).toEqual([
      'Check: ORS ID 001, Bengal <Steel>, 12 Mill Road (same address line 1) • Name: −re-ex has Bengal Steelworks +registration service has Bengal <Steel> • Town: −re-ex has Kolkata +registration service has Howrah',
      'Check: ORS ID 002, Bengal Steelworks, 12 Mill Road (no conflicting details). Already paired with ORS ID 002, Bengal Steelworks, 12 Mill Road'
    ])
  })

  test('Should ask a person to check a site that the applications a summary log can use give several ORS IDs', async () => {
    const granted = { accreditationNumber: 'A27ER5000490001ST' }
    const live = { applicationReference: 'APP-2', applicationStatus: 'Started' }
    stubBackend({
      reEx: [
        reExSite('001', 'Bengal Steelworks', '12 Mill Road'),
        reExSite('002', 'Bengal Steelworks', '14 Mill Road'),
        reExSite('003', 'Indus Recycling', '4 Port Lane')
      ],
      registrationService: [
        registrationServiceSite('001', 'Bengal Steelworks', '', granted),
        registrationServiceSite('004', 'Bengal Steelworks', '14 Mill Road', {
          ...granted,
          siteId: 2
        }),
        registrationServiceSite('003', 'Indus Recycling', '4 Port Lane', {
          ...granted,
          siteId: 3
        }),
        registrationServiceSite('007', 'Volga Fibres', '5 Quay Road', {
          ...granted,
          siteId: 4
        }),
        registrationServiceSite('005', 'Bengal Steelworks', '', live),
        registrationServiceSite('002', 'Bengal Steelworks', '14 Mill Road', {
          ...live,
          siteId: 2
        }),
        registrationServiceSite('003', 'Indus Recycling', '4 Port Lane', {
          ...live,
          siteId: 3
        }),
        registrationServiceSite('008', 'Volga Fibres', '5 Quay Road', {
          ...live,
          siteId: 4
        })
      ]
    })

    const { $ } = await getPage()

    const checks = (/** @type {string} */ id) =>
      tableRows($, id).map((row) => [row[2], row.at(-2)])
    expect(checks('same-number')).toEqual([
      ['001', 'Check: several candidates, several ORS IDs'],
      ['002', 'Check: several candidates, several ORS IDs'],
      ['003', '-']
    ])
    expect(
      tableRows($, 'registration-service-only').map((row) => row[2])
    ).toEqual(['Check: 008 (several ORS IDs)'])
  })

  test('Should say which renumbered sites must move in order, as a chain or a swap, and which are blocked', async () => {
    stubBackend({
      reEx: [
        reExSite('001', 'Bengal Steelworks', '12 Mill Road'),
        reExSite('002', 'Ganges Metals', '3 River Street'),
        reExSite('003', 'Indus Recycling', '4 Port Lane'),
        reExSite('004', 'Andes Paper', '1 Calle Uno'),
        reExSite('007', 'Rhine Metals', '8 Canal Street'),
        reExSite('009', 'Volga Fibres', '5 Quay Road')
      ],
      registrationService: [
        registrationServiceSite('005', 'Bengal Steelworks', '12 Mill Road'),
        registrationServiceSite('001', 'Ganges Metals', '3 River Street'),
        registrationServiceSite('004', 'Indus Recycling', '4 Port Lane'),
        registrationServiceSite('003', 'Andes Paper', '1 Calle Uno'),
        registrationServiceSite('010', 'Rhine Metals', '8 Canal Street'),
        registrationServiceSite('007', 'Volga Fibres', '5 Quay Road'),
        registrationServiceSite('009', 'Danube Glass', '2 Dock Lane')
      ]
    })

    const { $ } = await getPage()

    expect(tableRows($, 'different-number').map((row) => row.at(-3))).toEqual([
      'Chain: Ganges Metals, 3 River Street (moves to 002)',
      '-',
      'Swap: Andes Paper, 1 Calle Uno (moves to 004)',
      'Swap: Indus Recycling, 4 Port Lane (moves to 003)',
      'Blocked: Danube Glass, 2 Dock Lane keeps 009',
      'Clash: Danube Glass, 2 Dock Lane (keeps it)'
    ])
    expect($('h3').last().text()).toBe('In the registration service only (1)')
  })

  test('Should refuse a user who cannot read the decisions', async () => {
    vi.mocked(getUserSession).mockResolvedValue({
      ...mockUserSession,
      scopes: ['admin.read']
    })

    const { statusCode } = await getPage()

    expect(statusCode).toBe(statusCodes.forbidden)
  })

  test('Should pair the sites a person decided, saying who decided and why', async () => {
    const site = reExSite('001', 'Acme Recycling', '12 Mill Road')
    const copy = registrationServiceSite(
      '004',
      'Bengal Steelworks',
      '12 Mill Road'
    )
    stubBackend({
      reEx: [site],
      registrationService: [copy],
      decisions: [decisionOn(site, [copy], { reason: 'Renamed in 2025' })]
    })

    const { $ } = await getPage()

    expect(tableRows($, 'different-number')).toEqual([
      [
        '500049',
        'R26ER5000490001ST',
        '001',
        '004',
        'Acme Recycling',
        'India',
        '12 Mill Road',
        '2027 Approved, ORS ID 004',
        '-',
        'Decided by Ann Maintainer: Renamed in 2025',
        'Change ORS ID 001 in registration R26ER5000490001ST'
      ]
    ])
    expect($('[data-testid="re-ex-only"]')).toHaveLength(0)
    expect($('[data-testid="registration-service-only"]')).toHaveLength(0)
  })

  test('Should apply no decision to the sites of a year after 2026', async () => {
    const site = reExSite('001', 'Acme Recycling', '12 Mill Road')
    const copy = registrationServiceSite(
      '004',
      'Bengal Steelworks',
      '12 Mill Road'
    )
    stubBackend({
      reEx: [site],
      registrationService: [copy],
      decisions: [decisionOn(site, [copy])]
    })

    const { $ } = await getPage('2027')

    expect($('[data-testid="different-number"]')).toHaveLength(0)
    expect(tableRows($, 're-ex-only')).toHaveLength(1)
    expect(tableRows($, 'registration-service-only')).toHaveLength(1)
  })

  test('Should name the person who decided by their email when they have no name', async () => {
    const site = reExSite('001', 'Bengal Steelworks', '12 Mill Road')
    const copy = registrationServiceSite(
      '001',
      'Bengal Steelworks',
      '12 Mill Road'
    )
    stubBackend({
      reEx: [site],
      registrationService: [copy],
      decisions: [
        decisionOn(site, [copy], {
          decidedBy: { id: 'user-2', email: 'maintainer@example.com' }
        })
      ]
    })

    const { $ } = await getPage()

    expect(tableRows($, 'same-number')[0].at(-2)).toBe(
      'Decided by maintainer@example.com'
    )
  })

  test('Should show a site decided to have no registration service site in its own group', async () => {
    const site = reExSite('001', 'Bengal Steelworks', '12 Mill Road')
    const otherSite = reExSite('002', 'Ganges Metals', '3 River Street')
    stubBackend({
      reEx: [site, otherSite],
      registrationService: [
        registrationServiceSite('001', 'Volga Fibres', '5 Quay Road')
      ],
      decisions: [
        decisionOn(site, [], { reason: 'Closed in 2025' }),
        decisionOn(otherSite, [])
      ]
    })

    const { $ } = await getPage()

    expect(
      $('h3:contains("Decided to have no registration service site")')
        .text()
        .trim()
    ).toBe(
      'Decided to have no registration service site (2, 1 sharing an ORS ID with the registration service)'
    )
    expect(tableRows($, 'no-counterpart')).toEqual([
      [
        '500049',
        'R26ER5000490001ST',
        '001',
        'Bengal Steelworks',
        'India',
        '12 Mill Road',
        'Decided by Ann Maintainer: Closed in 2025',
        'Check: ORS ID 001 also held by Volga Fibres, 5 Quay Road. A different site, or the same site with differing details?',
        'Change ORS ID 001 in registration R26ER5000490001ST'
      ],
      [
        '500049',
        'R26ER5000490001ST',
        '002',
        'Ganges Metals',
        'India',
        '3 River Street',
        'Decided by Ann Maintainer',
        '-',
        'Change ORS ID 002 in registration R26ER5000490001ST'
      ]
    ])
    expect($('[data-testid="re-ex-only"]')).toHaveLength(0)
  })

  test('Should link each 2026 site that needs a person to its decide page', async () => {
    stubBackend({
      reEx: [
        reExSite('001', 'Bengal Steelworks', '12 Mill Road'),
        reExSite('002', 'Bengal Steelworks', '14 Mill Road'),
        reExSite('003', 'Ganges Metals', '3 River Street'),
        reExSite('004', 'Indus Recycling', '4 Port Lane')
      ],
      registrationService: [
        registrationServiceSite('001', 'Bengal Steelworks', ''),
        registrationServiceSite('005', 'Bengal Steelworks', '14 Mill Road'),
        registrationServiceSite('003', 'Ganges Metals', '3 River Street'),
        registrationServiceSite('006', 'Volga Fibres', '5 Quay Road')
      ]
    })

    const { $ } = await getPage()

    expect(actionsOf($, 'same-number')).toEqual([
      {
        text: 'Decide ORS ID 001 in registration R26ER5000490001ST',
        href: '/overseas-sites/matches/decide/R26ER5000490001ST/001'
      },
      null
    ])
    expect(actionsOf($, 'different-number')).toEqual([
      {
        text: 'Decide ORS ID 002 in registration R26ER5000490001ST',
        href: '/overseas-sites/matches/decide/R26ER5000490001ST/002'
      }
    ])
    expect(actionsOf($, 're-ex-only')).toEqual([
      {
        text: 'Decide ORS ID 004 in registration R26ER5000490001ST',
        href: '/overseas-sites/matches/decide/R26ER5000490001ST/004'
      }
    ])
    expect(lastHeadingOf($, 'registration-service-only')).toBe(
      'ORS ID also held in re-ex by'
    )
  })

  test('Should link each 2026 site a person decided to its decide page, to change the decision', async () => {
    const pairedSite = reExSite('001', 'Acme Recycling', '12 Mill Road')
    const copy = registrationServiceSite(
      '004',
      'Bengal Steelworks',
      '12 Mill Road'
    )
    const unpairedSite = reExSite('002', 'Ganges Metals', '3 River Street')
    const keptSite = reExSite('003', 'Indus Recycling', '4 Port Lane')
    const keptCopy = registrationServiceSite(
      '003',
      'Delta Steel',
      '9 Dock Road',
      {
        siteId: 2
      }
    )
    stubBackend({
      reEx: [pairedSite, unpairedSite, keptSite],
      registrationService: [copy, keptCopy],
      decisions: [
        decisionOn(pairedSite, [copy]),
        decisionOn(unpairedSite, []),
        decisionOn(keptSite, [keptCopy])
      ]
    })

    const { $ } = await getPage()

    expect(actionsOf($, 'same-number')).toEqual([
      {
        text: 'Change ORS ID 003 in registration R26ER5000490001ST',
        href: '/overseas-sites/matches/decide/R26ER5000490001ST/003'
      }
    ])

    expect(actionsOf($, 'different-number')).toEqual([
      {
        text: 'Change ORS ID 001 in registration R26ER5000490001ST',
        href: '/overseas-sites/matches/decide/R26ER5000490001ST/001'
      }
    ])
    expect(actionsOf($, 'no-counterpart')).toEqual([
      {
        text: 'Change ORS ID 002 in registration R26ER5000490001ST',
        href: '/overseas-sites/matches/decide/R26ER5000490001ST/002'
      }
    ])
  })

  test('Should link no 2026 site without an ORS ID, since a decision is recorded against it', async () => {
    stubBackend({
      reEx: [
        { ...reExSite('001', 'Indus Recycling', '4 Port Lane'), orsId: null }
      ],
      registrationService: [
        registrationServiceSite('002', 'Volga Fibres', '5 Quay Road')
      ]
    })

    const { $ } = await getPage()

    expect(actionsOf($, 're-ex-only')).toEqual([null])
  })

  test('Should link no site of a year after 2026 to a decide page', async () => {
    stubBackend({
      reEx: [reExSite('001', 'Indus Recycling', '4 Port Lane')],
      registrationService: [
        registrationServiceSite('002', 'Volga Fibres', '5 Quay Road')
      ]
    })

    const { $ } = await getPage('2027')

    expect($('[data-testid="re-ex-only"] a')).toHaveLength(0)
    expect(lastHeadingOf($, 're-ex-only')).toBe('ORS ID also held by')
  })

  describe('a registration service only site', () => {
    /**
     * Each link in the registration service only table, as its text and
     * address.
     *
     * @param {cheerio.CheerioAPI} $
     */
    const registrationServiceOnlyLinks = ($) =>
      $('[data-testid="registration-service-only"] tbody a')
        .toArray()
        .map((link) => ({
          text: $(link).text().trim(),
          href: $(link).attr('href')
        }))

    test('Should link each 2026 site it is compared with, or that holds its ORS ID, to its decide page', async () => {
      stubBackend(sitesInEveryGroup)

      const { $ } = await getPage()

      expect(registrationServiceOnlyLinks($)).toEqual([
        {
          text: 'ORS ID 002, Ganges Metals, 3 River Street',
          href: '/overseas-sites/matches/decide/R26ER5000490001ST/002'
        },
        {
          text: 'ORS ID 003, Indus Recycling, 4 Port Lane',
          href: '/overseas-sites/matches/decide/R26ER5000490001ST/003'
        },
        {
          text: 'Indus Recycling, 4 Port Lane',
          href: '/overseas-sites/matches/decide/R26ER5000490001ST/003'
        },
        {
          text: 'ORS ID 005, Kaveri Plastics, 8 Canal Road',
          href: '/overseas-sites/matches/decide/R26ER5000490001ST/005'
        }
      ])
    })

    test('Should not link a 2026 site with no ORS ID', async () => {
      stubBackend({
        reEx: [
          { ...reExSite('001', 'Volga Fibres', '4 Port Lane'), orsId: null }
        ],
        registrationService: [
          registrationServiceSite('002', 'Volga Fibres', '5 Quay Road')
        ]
      })

      const { $ } = await getPage()

      expect(tableRows($, 'registration-service-only')[0][7]).toContain(
        'Volga Fibres, 4 Port Lane'
      )
      expect(registrationServiceOnlyLinks($)).toEqual([])
    })

    test('Should link no 2026 site in a year after 2026', async () => {
      stubBackend(sitesInEveryGroup)

      const { $ } = await getPage('2027')

      expect(tableRows($, 'registration-service-only')).not.toHaveLength(0)
      expect(registrationServiceOnlyLinks($)).toEqual([])
    })
  })

  test('Should show no groups when the decisions cannot be read', async () => {
    stubBackend({ decisions: statusCodes.internalServerError })

    const { $ } = await getPage()

    expect($('.govuk-error-summary').text()).toContain(
      'There was a problem matching the overseas reprocessing sites. Please try again.'
    )
    expect($('table, .govuk-inset-text')).toHaveLength(0)
  })

  test('Should send a visit that names no report year to the default year', async () => {
    const { statusCode, headers } = await server.inject({
      method: 'GET',
      url: pagePath,
      auth: { strategy: 'session', credentials: mockUserSession }
    })

    expect(statusCode).toBe(statusCodes.found)
    expect(headers.location).toMatch(/^\/overseas-sites\/matches\?year=\d{4}$/)
  })

  test('Should say so when a group is empty', async () => {
    stubBackend({ reEx: [], registrationService: [] })

    const { $ } = await getPage()

    expect($('table, details:has(table)')).toHaveLength(0)
    expect(
      $('.govuk-inset-text')
        .toArray()
        .map((inset) => $(inset).text().trim())
    ).toEqual([
      'No sites match with the same ORS ID.',
      'No sites match with a different ORS ID.',
      'Every re-ex site matches a registration service site.',
      'No re-ex site has been decided to have no registration service site.',
      'Every registration service site matches a re-ex site.'
    ])
  })

  test.each([
    [
      statusCodes.badGateway,
      'The registration service did not respond. Please try again later.'
    ],
    [
      statusCodes.serviceUnavailable,
      'The registration service is not available. Please try again later.'
    ],
    [
      statusCodes.internalServerError,
      'There was a problem matching the overseas reprocessing sites. Please try again.'
    ]
  ])(
    'Should explain a %i from the backend and show no groups',
    async (status, message) => {
      stubBackend({ registrationService: status })

      const { $, statusCode } = await getPage()

      expect(statusCode).toBe(statusCodes.ok)
      expect($('.govuk-error-summary').text()).toContain(message)
      expect($('table, .govuk-inset-text')).toHaveLength(0)
    }
  )

  test('Should not blame the registration service when re-ex cannot be read', async () => {
    stubBackend({ reEx: statusCodes.serviceUnavailable })

    const { $ } = await getPage()

    expect($('.govuk-error-summary').text()).toContain(
      'There was a problem matching the overseas reprocessing sites. Please try again.'
    )
    expect($('table, .govuk-inset-text')).toHaveLength(0)
  })

  test('Should explain a backend answer it cannot read and show no groups', async () => {
    mswServer.use(
      http.get(`${backendUrl}/v1/admin/overseas-sites`, () =>
        HttpResponse.json({})
      ),
      http.get(
        `${backendUrl}/v1/admin/registration-service/overseas-sites`,
        () => HttpResponse.json({})
      ),
      http.get(`${backendUrl}/overseas-site-match-decisions`, () =>
        HttpResponse.json({})
      )
    )

    const { $ } = await getPage()

    expect($('.govuk-error-summary').text()).toContain(
      'There was a problem matching the overseas reprocessing sites. Please try again.'
    )
    expect($('table, .govuk-inset-text')).toHaveLength(0)
  })

  describe('ORS ID changes applied after the registration service was read', () => {
    /**
     * A 2026 site whose registration's ORS ID changes were sent.
     *
     * @param {AppliedSite['application']['status']} status
     * @param {string} appliedAt
     * @param {string} [registrationNumber]
     * @returns {AppliedSite}
     */
    const appliedSite = (
      status,
      appliedAt,
      registrationNumber = registration.registrationNumber
    ) => ({
      organisationNumber: String(registration.orgId),
      registrationNumber,
      orsId: '002',
      application: {
        status,
        requestId: `request-at-${appliedAt}`,
        moves: [{ copy: { year: 2027, siteId: 1 }, from: '007', to: '002' }],
        appliedBy: { id: 'user-2', email: 'maintainer@example.com' },
        appliedAt
      }
    })

    const staleNotice =
      'Important The registration service sites on this page were read on 10 December 2026 at 10:28am, before ORS ID changes were sent to it on 10 December 2026 at 10:30am, so they may not show what those changes did. They are read again when the page is loaded after 10 December 2026 at 10:33am.'

    /** @param {cheerio.CheerioAPI} $ */
    const noticeOf = ($) =>
      $('[data-testid="registration-service-read-before-apply"]')
        .text()
        .replaceAll(/\s+/g, ' ')
        .trim()

    /**
     * Loads the page at 10:28, which reads the registration service, and
     * then has ORS ID changes recorded as sent at 10:30. Gives the page as
     * it was loaded at 10:28.
     *
     * @param {AppliedSite[]} applied
     */
    const readThenApply = async (applied) => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date('2026-12-10T10:28:00.000Z'))
      stubBackend(sitesInEveryGroup)
      const before = await getPage()
      stubBackend({ ...sitesInEveryGroup, applied })
      vi.setSystemTime(new Date('2026-12-10T10:31:00.000Z'))
      return before
    }

    test('Should say the sites were read before the latest apply, and when they are read again, without reading the registration service again', async () => {
      const before = await readThenApply([
        appliedSite('applied', '2026-12-10T10:30:00.000Z')
      ])

      const { $ } = await getPage()

      expect(noticeOf($)).toBe(staleNotice)
      expect(tableRows($, 'different-number')).toEqual(
        tableRows(before.$, 'different-number')
      )
      expect(registrationServiceReads).toBe(1)
    })

    test('Should say so on the page of every year, since one read serves them all', async () => {
      await readThenApply([appliedSite('applied', '2026-12-10T10:30:00.000Z')])

      const { $ } = await getPage('2027')

      expect(noticeOf($)).toBe(staleNotice)
      expect(registrationServiceReads).toBe(1)
    })

    test('Should say so after changes whose outcome is not known', async () => {
      await readThenApply([appliedSite('pending', '2026-12-10T10:30:00.000Z')])

      const { $ } = await getPage()

      expect(noticeOf($)).toBe(staleNotice)
    })

    test('Should not count changes the registration service refused', async () => {
      await readThenApply([appliedSite('refused', '2026-12-10T10:30:00.000Z')])

      const { $ } = await getPage()

      expect(noticeOf($)).toBe('')
    })

    test('Should say nothing once the registration service is read again', async () => {
      await readThenApply([appliedSite('applied', '2026-12-10T10:30:00.000Z')])
      vi.setSystemTime(new Date('2026-12-10T10:33:00.000Z'))

      const { $ } = await getPage()

      expect(noticeOf($)).toBe('')
      expect(registrationServiceReads).toBe(2)
    })

    test('Should say so of changes sent as the read began', async () => {
      await readThenApply([appliedSite('applied', '2026-12-10T10:28:00.000Z')])

      const { $ } = await getPage()

      expect(noticeOf($)).toContain(
        'were read on 10 December 2026 at 10:28am, before ORS ID changes were sent to it on 10 December 2026 at 10:28am'
      )
    })

    test('Should name the latest of the registrations sent', async () => {
      await readThenApply([
        appliedSite('applied', '2026-12-10T10:30:00.000Z'),
        appliedSite('applied', '2026-12-10T10:20:00.000Z', 'R26ER5000500002PA')
      ])

      const { $ } = await getPage()

      expect(noticeOf($)).toBe(staleNotice)
    })

    test('Should say nothing of changes applied before the read', async () => {
      await readThenApply([appliedSite('applied', '2026-12-10T10:27:00.000Z')])

      const { $ } = await getPage()

      expect(noticeOf($)).toBe('')
    })
  })

  describe('the list of ORS ID changes', () => {
    const downloadPath = '/overseas-sites/matches/ors-id-changes'

    const download = () =>
      server.inject({
        method: 'GET',
        url: downloadPath,
        auth: { strategy: 'session', credentials: mockUserSession }
      })

    const renumberedSites = {
      reEx: [reExSite('002', 'Bengal Steelworks', '12 Mill Road')],
      registrationService: [
        registrationServiceSite('007', 'Bengal Steelworks', '12 Mill Road', {
          siteId: 4
        })
      ]
    }

    test('Should offer the list, and applying it, once no 2026 site needs a person', async () => {
      stubBackend(renumberedSites)

      const { $ } = await getPage()

      expect($('[data-testid="ors-id-changes-download"]').attr('href')).toBe(
        downloadPath
      )
      expect($('[data-testid="ors-id-changes-apply"]').attr('href')).toBe(
        `${downloadPath}/apply`
      )
      expect(
        $('[data-testid="ors-id-changes-sites-needing-a-person"]')
      ).toHaveLength(0)
    })

    test('Should offer the list when a 2026 site the rules settled has an old investigation flag, showing no flag', async () => {
      stubBackend({
        ...renumberedSites,
        flags: [flagOn(renumberedSites.reEx[0], 'Check the address')]
      })

      const { $ } = await getPage()

      expect($('[data-testid="ors-id-changes-download"]').attr('href')).toBe(
        downloadPath
      )
      expect($('[data-testid="app-page-body"]').text()).not.toContain('Flagged')
    })

    test('Should download the list of ORS ID changes as a CSV named for when it was taken', async () => {
      const reExQueries = stubBackend({
        ...renumberedSites,
        registrationService: [
          registrationServiceSite('007', 'Bengal Steelworks', '12 Mill Road', {
            siteId: 4,
            accreditationNumber: 'A27ER5000490001ST'
          })
        ]
      })

      const { statusCode, headers, payload } = await download()

      expect(statusCode).toBe(statusCodes.ok)
      expect(reExQueries).toEqual(['?year=2026&all=true'])
      expect(headers['content-type']).toBe('text/csv; charset=utf-8')
      expect(headers['content-disposition']).toMatch(
        /^attachment; filename="ors-id-changes-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}Z\.csv"$/
      )
      expect(payload.replace(/^\uFEFF/, '').split('\n')).toEqual([
        'Registration number,Accreditation number,Registration material,Application year,Application reference,Site ID,Current ORS ID,New ORS ID,Application created,Before fix,Operator name,Site name,Site country,Site address',
        'R26ER5000490001ST,A27ER5000490001ST,steel,2027,APP-1,4,007,002,,Yes,Made Up Exports Ltd,Bengal Steelworks,India,'
      ])
    })

    test('Should read each operator once, however many of its sites and registrations change', async () => {
      const secondRegistration = {
        registrationNumber: 'R26ER5000490002AL',
        packagingWasteCategory: 'aluminium'
      }
      const secondOperator = {
        orgId: 500050,
        registrationNumber: 'R26ER5000500001PA',
        packagingWasteCategory: 'paper'
      }
      stubBackend({
        reEx: [
          reExSite('002', 'Bengal Steelworks', '12 Mill Road'),
          {
            ...reExSite('003', 'Ganges Metals', '3 River Street'),
            ...secondRegistration
          },
          {
            ...reExSite('004', 'Andes Paper', '1 Calle Uno'),
            ...secondOperator
          }
        ],
        registrationService: [
          registrationServiceSite('007', 'Bengal Steelworks', '12 Mill Road'),
          {
            ...registrationServiceSite(
              '008',
              'Ganges Metals',
              '3 River Street',
              { siteId: 2 }
            ),
            ...secondRegistration
          },
          {
            ...registrationServiceSite('009', 'Andes Paper', '1 Calle Uno', {
              siteId: 3
            }),
            ...secondOperator
          }
        ],
        operatorNames: {
          [registration.orgId]: 'Made Up Exports Ltd',
          [secondOperator.orgId]: 'Invented Paper Traders Ltd'
        }
      })

      const { payload } = await download()

      expect(operatorReads.toSorted()).toEqual([
        String(registration.orgId),
        String(secondOperator.orgId)
      ])
      expect(
        payload
          .replace(/^\uFEFF/, '')
          .split('\n')
          .slice(1)
          .map((row) => row.split(',').slice(10, 12))
      ).toEqual([
        ['Made Up Exports Ltd', 'Bengal Steelworks'],
        ['Made Up Exports Ltd', 'Ganges Metals'],
        ['Invented Paper Traders Ltd', 'Andes Paper']
      ])
    })

    test('Should name an operator that cannot be found rather than leave its name out', async () => {
      stubBackend({ ...renumberedSites, operatorNames: {} })

      const { statusCode, headers, result } = await download()
      const $ = cheerio.load(String(result))

      expect(statusCode).toBe(statusCodes.ok)
      expect(headers['content-type']).toContain('text/html')
      expect($('.govuk-error-summary').text()).toContain(
        'The operator with organisation number 500049 could not be found, so the list of ORS ID changes cannot name it.'
      )
    })

    test('Should say there was a problem when the operators cannot be read', async () => {
      stubBackend(renumberedSites)
      mswServer.use(
        http.get(
          `${backendUrl}/organisations`,
          () =>
            new HttpResponse(null, { status: statusCodes.internalServerError })
        )
      )

      const { result } = await download()
      const $ = cheerio.load(String(result))

      expect($('.govuk-error-summary').text()).toContain(
        'There was a problem matching the overseas reprocessing sites. Please try again.'
      )
    })

    test('Should give each change the time its application was created', async () => {
      stubBackend({
        ...renumberedSites,
        registrationService: renumberedSites.registrationService.map(
          (site) => ({
            ...site,
            applicationCreatedAt: '2026-08-14T09:30:00.000Z'
          })
        )
      })

      const { payload } = await download()

      expect(
        payload
          .replace(/^\uFEFF/, '')
          .split('\n')
          .at(1)
      ).toBe(
        'R26ER5000490001ST,,steel,2027,APP-1,4,007,002,2026-08-14T09:30:00.000Z,Yes,Made Up Exports Ltd,Bengal Steelworks,India,'
      )
    })

    test('Should say how many 2026 sites need a person instead of offering the list', async () => {
      stubBackend({
        reEx: [
          reExSite('001', 'Bengal Steelworks', '12 Mill Road'),
          reExSite('002', 'Ganges Metals', '3 River Street')
        ],
        registrationService: [
          registrationServiceSite('001', 'Bengal Steelworks', '12 Mill Road')
        ]
      })

      const { $ } = await getPage()

      expect($('[data-testid="ors-id-changes-download"]')).toHaveLength(0)
      expect($('[data-testid="ors-id-changes-apply"]')).toHaveLength(0)
      expect(
        $('[data-testid="ors-id-changes-sites-needing-a-person"]').text()
      ).toBe(
        'The list of ORS ID changes can be downloaded once no 2026 site needs a person. 1 site needs one.'
      )
    })

    test('Should count each 2026 site that needs a person', async () => {
      stubBackend({
        reEx: [
          reExSite('002', 'Ganges Metals', '3 River Street'),
          reExSite('003', 'Indus Recycling', '4 Port Lane')
        ],
        registrationService: [
          registrationServiceSite('001', 'Bengal Steelworks', '12 Mill Road')
        ]
      })

      const { $ } = await getPage()

      expect(
        $('[data-testid="ors-id-changes-sites-needing-a-person"]').text()
      ).toContain('2 sites need one.')
    })

    test('Should send a download to the matching page while a 2026 site needs a person', async () => {
      stubBackend({
        reEx: [reExSite('002', 'Ganges Metals', '3 River Street')],
        registrationService: [
          registrationServiceSite('001', 'Bengal Steelworks', '12 Mill Road')
        ]
      })

      const { statusCode, headers } = await download()

      expect(statusCode).toBe(statusCodes.found)
      expect(headers.location).toBe('/overseas-sites/matches?year=2026')
    })

    test('Should name each decision that chose a registration service site that no longer exists, linking to its decide page', async () => {
      const site = reExSite('001', 'Bengal Steelworks', '12 Mill Road')
      const kept = registrationServiceSite(
        '001',
        'Bengal Steelworks',
        '12 Mill Road'
      )
      const gone = registrationServiceSite(
        '001',
        'Bengal Steelworks',
        '12 Mill Road',
        { applicationReference: 'APP-9', siteId: 7 }
      )
      const goneWithoutReference = registrationServiceSite(
        '001',
        'Bengal Steelworks',
        '12 Mill Road',
        { applicationReference: null, year: 2028, siteId: 8 }
      )
      stubBackend({
        reEx: [site],
        registrationService: [kept],
        decisions: [decisionOn(site, [kept, gone, goneWithoutReference])]
      })

      const { $ } = await getPage()

      expect($('[data-testid="ors-id-changes-download"]')).toHaveLength(0)
      expect(
        $('[data-testid="ors-id-changes-missing-copies"] a')
          .toArray()
          .map((link) => [$(link).text(), $(link).attr('href')])
      ).toEqual([
        [
          'Registration R26ER5000490001ST, ORS ID 001: the chosen 2027 site 7 on application APP-9 no longer exists',
          '/overseas-sites/matches/decide/R26ER5000490001ST/001'
        ],
        [
          'Registration R26ER5000490001ST, ORS ID 001: the chosen 2028 site 8 no longer exists',
          '/overseas-sites/matches/decide/R26ER5000490001ST/001'
        ]
      ])
    })

    test('Should send a download to the matching page while a decision chose a registration service site that no longer exists', async () => {
      const site = reExSite('001', 'Bengal Steelworks', '12 Mill Road')
      const gone = registrationServiceSite(
        '001',
        'Bengal Steelworks',
        '12 Mill Road',
        { siteId: 7 }
      )
      stubBackend({
        reEx: [site],
        registrationService: [
          registrationServiceSite('001', 'Bengal Steelworks', '12 Mill Road')
        ],
        decisions: [decisionOn(site, [gone])]
      })

      const { statusCode, headers } = await download()

      expect(statusCode).toBe(statusCodes.found)
      expect(headers.location).toBe('/overseas-sites/matches?year=2026')
    })

    test('Should not mention the list on a year other than the 2026 sites people decide on', async () => {
      stubBackend(renumberedSites)

      const { $ } = await getPage('2027')

      expect($('[data-testid="ors-id-changes"]')).toHaveLength(0)
    })

    test('Should say so when the sites cannot be read for the list', async () => {
      stubBackend({ registrationService: statusCodes.serviceUnavailable })

      const { statusCode, result } = await download()
      const $ = cheerio.load(String(result))

      expect(statusCode).toBe(statusCodes.ok)
      expect($('.govuk-error-summary').text()).toContain(
        'The registration service is not available. Please try again later.'
      )
    })

    test('Should refuse the list to a user who cannot decide matches', async () => {
      vi.mocked(getUserSession).mockResolvedValue({
        ...mockUserSession,
        scopes: ['admin.read']
      })
      stubBackend(renumberedSites)

      const { statusCode } = await download()

      expect(statusCode).toBe(statusCodes.forbidden)
    })
  })
})
