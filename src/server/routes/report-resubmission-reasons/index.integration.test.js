import { vi } from 'vitest'
import * as cheerio from 'cheerio'
import { config } from '#config/config.js'
import { statusCodes } from '#server/common/constants/status-codes.js'
import { mockUserSession } from '#server/common/test-helpers/fixtures.js'
import {
  accreditationView,
  reprocessorView
} from '#server/common/test-helpers/registration-view.js'
import { getUserSession } from '#server/common/helpers/auth/get-user-session.js'
import { createMockOidcServer } from '#server/common/test-helpers/mock-oidc.js'
import { http, server as mswServer, HttpResponse } from '#vite/setup-msw.js'
import { createServer } from '#server/server.js'

vi.mock('#server/common/helpers/auth/get-user-session.js', () => ({
  getUserSession: vi.fn().mockReturnValue(null)
}))

describe('report-resubmission-reasons', () => {
  const backendUrl = config.get('eprBackendUrl')
  const organisationNumber = '500123'
  const registrationNumber = 'R25SR500020912PA'
  const REGISTRATION_URL = `/organisations/${organisationNumber}/registrations/${registrationNumber}`
  const ACCREDITED = `${REGISTRATION_URL}/accreditations/2026/reports/monthly/3/submissions/1`
  const REGISTERED_ONLY = `${REGISTRATION_URL}/reports/2026/quarterly/1/submissions/1`
  const pageUrl = `${ACCREDITED}/resubmission-reasons`
  const csvUrl = `${pageUrl}/csv`

  const authOptions = { strategy: 'session', credentials: mockUserSession }

  const upload = {
    uploadedAt: '2026-11-19T12:26:26.358Z',
    summaryLog: { summaryLogId: 'sl-upload', fileId: 'f-upload' }
  }
  const operatorRequest = {
    requestedAt: '2026-12-02T10:14:00.000Z',
    requestedBy: { id: 'u1', email: 'op@example.com', name: 'Olivia Operator' }
  }
  const comparison = {
    reportSource: {
      summaryLogId: 'sl-source',
      fileId: 'f-source',
      submittedAt: '2026-04-12T09:00:00.000Z'
    },
    latest: {
      summaryLogId: 'sl-latest',
      fileId: 'f-latest',
      submittedAt: '2026-11-19T12:26:26.358Z'
    },
    changedFields: [
      'recyclingActivity.suppliers',
      'recyclingActivity.totalTonnageReceived'
    ],
    sections: {}
  }
  const withSections = {
    ...comparison,
    sections: {
      wasteReceived: [
        {
          rowId: '1018',
          wasteRecordType: 'received',
          change: 'changed',
          fields: [
            {
              field: 'ACTIVITIES_CARRIED_OUT_BY_SUPPLIER',
              before: 'BAILING',
              after: 'BALING'
            }
          ]
        },
        {
          rowId: '1094',
          wasteRecordType: 'received',
          change: 'added',
          fields: [
            {
              field: 'TONNAGE_RECEIVED_FOR_RECYCLING',
              before: null,
              after: 10.91
            },
            { field: 'NOT_IN_THE_HEADING_MAP', before: null, after: 'x' }
          ]
        }
      ],
      wasteExported: [
        {
          rowId: '2001',
          wasteRecordType: 'exported',
          change: 'movedIn',
          fields: [{ field: 'DATE_OF_EXPORT', before: false, after: true }]
        }
      ],
      wasteRepatriated: [
        {
          rowId: '3001',
          wasteRecordType: 'exported',
          change: 'removed',
          fields: [{ field: 'GROSS_WEIGHT', before: 'a, "b"\nc', after: null }]
        }
      ],
      wasteSentOn: [
        {
          rowId: '4001',
          wasteRecordType: 'sentOn',
          change: 'movedOut',
          fields: [
            { field: 'NET_WEIGHT', before: '=SUM(A1)', after: { odd: 1 } }
          ]
        }
      ]
    }
  }

  let server

  beforeAll(async () => {
    createMockOidcServer()
    server = await createServer()
    await server.initialize()
  })

  afterAll(async () => {
    await server.stop({ timeout: 0 })
  })

  const organisation = {
    name: 'ACME ltd',
    displayName: 'ACME',
    organisationNumber,
    status: { current: 'approved' },
    submittedToRegulator: { code: 'ea' },
    registrations: {
      [registrationNumber]: reprocessorView({
        accreditations: { 2026: accreditationView('ACC-50030-001') }
      })
    }
  }

  /**
   * @param {number} submissionNumber
   * @param {string} status
   * @param {string | null} submittedAt
   */
  const marchSubmission = (submissionNumber, status, submittedAt) => ({
    year: 2026,
    period: 3,
    submissionNumber,
    startDate: '2026-03-01',
    endDate: '2026-03-31',
    dueDate: '2026-04-20',
    periodStatus: status,
    report: {
      id: `report-${submissionNumber}`,
      status,
      submissionNumber,
      submittedAt
    }
  })
  const submittedFirst = marchSubmission(
    1,
    'submitted',
    '2026-04-10T09:00:00.000Z'
  )

  /** @param {object[]} reportingPeriods - March's monthly submissions */
  const stubCalendar = (reportingPeriods) =>
    mswServer.use(
      http.get(`${backendUrl}${REGISTRATION_URL}/reports/2026/calendar`, () =>
        HttpResponse.json({
          year: 2026,
          accredited: {
            accreditationNumber: 'ACC-50030-001',
            reportingPeriods: reportingPeriods.map((item) => ({
              ...item,
              cadence: 'monthly'
            }))
          }
        })
      )
    )

  beforeEach(() => {
    vi.mocked(getUserSession).mockResolvedValue(mockUserSession)
    mswServer.use(
      http.get(`${backendUrl}/organisations/${organisationNumber}`, () =>
        HttpResponse.json(organisation)
      )
    )
    stubCalendar([submittedFirst])
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  const stubReasons = (body, path = ACCREDITED, status = statusCodes.ok) =>
    mswServer.use(
      http.get(`${backendUrl}${path}/resubmission-reasons`, () =>
        HttpResponse.json(body, { status })
      )
    )

  const load = async (url = pageUrl) => {
    const { result, statusCode, headers } = await server.inject({
      method: 'GET',
      url,
      auth: authOptions
    })
    return { $: cheerio.load(result), statusCode, headers, result }
  }

  test('unauthenticated requests are rejected', async () => {
    const { statusCode } = await server.inject({ method: 'GET', url: pageUrl })
    expect(statusCode).toBe(statusCodes.unauthorised)
  })

  test('titles the page after the period and has breadcrumbs but no back link', async () => {
    stubReasons({
      flaggedBecause: { closedPeriodRestated: upload },
      changesSinceSubmission: comparison
    })

    const { $, statusCode } = await load()

    expect(statusCode).toBe(statusCodes.ok)
    expect($('h1').text().trim()).toBe('Why March 2026 requires resubmission')
    expect($('.govuk-breadcrumbs a[href$="/years/2026"]')).toHaveLength(1)
    expect($('.govuk-back-link')).toHaveLength(0)
  })

  const holderDetails = ($) =>
    Object.fromEntries(
      $('.govuk-summary-list__row')
        .toArray()
        .map((row) => [
          $(row).find('.govuk-summary-list__key').text().trim(),
          $(row).find('.govuk-summary-list__value').text().trim()
        ])
    )

  describe('a submission that has since been resubmitted', () => {
    const flaggedOnUpload = {
      flaggedBecause: { closedPeriodRestated: upload },
      changesSinceSubmission: comparison
    }

    test('says in the past tense why the submission required resubmission, and when it was resubmitted', async () => {
      stubReasons(flaggedOnUpload)
      stubCalendar([
        submittedFirst,
        marchSubmission(2, 'submitted', '2026-12-05T14:30:00.000Z')
      ])

      const { $ } = await load()

      expect($('h1').text().trim()).toBe(
        'Why report for March 2026 submission 1 required resubmission'
      )
      expect($.text()).toContain(
        'Report has since been resubmitted on 5 December 2026 at 2:30pm'
      )
      expect($.text()).toContain('Summary log it was flagged on')
      expect($.text()).not.toContain('Latest submitted summary log')
    })

    test('dates the resubmission by the next submitted submission, not later ones', async () => {
      stubReasons(flaggedOnUpload)
      stubCalendar([
        submittedFirst,
        marchSubmission(2, 'submitted', '2026-12-05T14:30:00.000Z'),
        marchSubmission(3, 'submitted', '2026-12-20T10:00:00.000Z')
      ])

      const { $ } = await load()

      expect($.text()).toContain(
        'Report has since been resubmitted on 5 December 2026 at 2:30pm'
      )
    })

    test.each([
      [
        'not yet started',
        { ...marchSubmission(2, 'requires_resubmission', null), report: null }
      ],
      ['only a draft', marchSubmission(2, 'in_progress', null)]
    ])(
      'still treats a submission as awaiting resubmission while its resubmission is %s',
      async (_, resubmission) => {
        stubReasons(flaggedOnUpload)
        stubCalendar([submittedFirst, resubmission])

        const { $ } = await load()

        expect($('h1').text().trim()).toBe(
          'Why March 2026 requires resubmission'
        )
        expect($.text()).not.toContain('since been resubmitted')
        expect($.text()).toContain('Latest submitted summary log')
      }
    )
  })

  test('names the organisation, registration and accreditation of an accredited report', async () => {
    stubReasons({
      flaggedBecause: { closedPeriodRestated: upload },
      changesSinceSubmission: comparison
    })

    const { $ } = await load()

    expect(holderDetails($)).toEqual({
      Organisation: 'ACME ltd',
      'Registration number': registrationNumber,
      'Accreditation number': 'ACC-50030-001'
    })
  })

  test('titles a registered-only page with the quarter', async () => {
    stubReasons(
      {
        flaggedBecause: { closedPeriodRestated: upload },
        changesSinceSubmission: comparison
      },
      REGISTERED_ONLY
    )

    const { $, statusCode } = await load(
      `${REGISTERED_ONLY}/resubmission-reasons`
    )

    expect(statusCode).toBe(statusCodes.ok)
    expect($('h1').text().trim()).toBe(
      'Why Quarter 1 2026 requires resubmission'
    )
    expect(holderDetails($)).toEqual({
      Organisation: 'ACME ltd',
      'Registration number': registrationNumber
    })
  })

  test('shows the date of the flagging upload with a link to its summary log', async () => {
    stubReasons({
      flaggedBecause: { closedPeriodRestated: upload },
      changesSinceSubmission: comparison
    })

    const { $ } = await load()

    expect($.text()).toContain('19 November 2026 at 12:26pm')
    expect(
      $(`a[href="${REGISTRATION_URL}/summary-logs/sl-upload"]`)
    ).toHaveLength(1)
  })

  test('shows no summary log link when the flagging upload cannot be found', async () => {
    stubReasons({
      flaggedBecause: {
        closedPeriodRestated: {
          ...upload,
          summaryLog: { summaryLogId: null, fileId: 'f-upload' }
        }
      },
      changesSinceSubmission: comparison
    })

    const { $ } = await load()

    expect($.text()).toContain('19 November 2026 at 12:26pm')
    expect($(`a[href*="sl-upload"]`)).toHaveLength(0)
  })

  test('shows who asked for the resubmission and when', async () => {
    stubReasons({
      flaggedBecause: { operatorRequested: operatorRequest },
      changesSinceSubmission: comparison
    })

    const { $ } = await load()

    expect($.text()).toContain(
      'Requested by Olivia Operator on 2 December 2026 at 10:14am'
    )
  })

  test('falls back to the email when the requester has no name', async () => {
    stubReasons({
      flaggedBecause: {
        operatorRequested: {
          ...operatorRequest,
          requestedBy: { id: 'u1', email: 'op@example.com' }
        }
      },
      changesSinceSubmission: comparison
    })

    const { $ } = await load()

    expect($.text()).toContain('Requested by op@example.com')
  })

  test('shows both reasons when the report has both flags', async () => {
    stubReasons({
      flaggedBecause: {
        closedPeriodRestated: upload,
        operatorRequested: operatorRequest
      },
      changesSinceSubmission: comparison
    })

    const { $ } = await load()

    expect($.text()).toContain('changed figures in this report')
    expect($.text()).toContain('Requested by Olivia Operator')
  })

  test('links the report source and latest summary logs and labels the changed report fields', async () => {
    stubReasons({
      flaggedBecause: { closedPeriodRestated: upload },
      changesSinceSubmission: comparison
    })

    const { $ } = await load()

    expect(
      $(`a[href="${REGISTRATION_URL}/summary-logs/sl-source"]`)
    ).toHaveLength(1)
    expect(
      $(`a[href="${REGISTRATION_URL}/summary-logs/sl-latest"]`)
    ).toHaveLength(1)
    expect($.text()).toContain('12 April 2026 at 9:00am')
    const fields = $('.govuk-list--bullet li')
      .map((_, li) => $(li).text().trim())
      .get()
    expect(fields).toEqual(['Supplier details', 'Total tonnage received'])
  })

  test('falls back to the raw path for an unlabelled report field and tolerates unknown dates and logs', async () => {
    stubReasons({
      flaggedBecause: { closedPeriodRestated: upload },
      changesSinceSubmission: {
        ...comparison,
        reportSource: { summaryLogId: null, fileId: 'f', submittedAt: null },
        changedFields: ['somethingNew.field']
      }
    })

    const { $ } = await load()

    expect($('.govuk-list--bullet li').text().trim()).toBe('somethingNew.field')
    expect($.text()).toMatch(/Report source:\s+Summary log not found/)
  })

  test('says there is no submitted summary log when the report source is null', async () => {
    stubReasons({
      flaggedBecause: { closedPeriodRestated: upload },
      changesSinceSubmission: { ...comparison, reportSource: null }
    })

    const { $ } = await load()

    expect($.text()).toMatch(/Report source:\s+No submitted summary log/)
    expect($(`a[href*="sl-source"]`)).toHaveLength(0)
    expect($(`a[href*="sl-latest"]`)).toHaveLength(1)
  })

  test('omits the date when submittedAt is absent', async () => {
    stubReasons({
      flaggedBecause: { closedPeriodRestated: upload },
      changesSinceSubmission: {
        ...comparison,
        reportSource: { summaryLogId: 'sl-source', fileId: 'f-source' },
        latest: { summaryLogId: 'sl-latest', fileId: 'f-latest' }
      }
    })

    const { $ } = await load()

    expect($('.govuk-list li').text()).not.toContain('(submitted')
    expect(
      $(`a[href="${REGISTRATION_URL}/summary-logs/sl-source"]`)
    ).toHaveLength(1)
  })

  test('says nothing has changed when there are no changed fields or rows', async () => {
    stubReasons({
      flaggedBecause: { closedPeriodRestated: upload },
      changesSinceSubmission: { ...comparison, changedFields: [] }
    })

    const { $ } = await load()

    expect($.text()).toContain('No changes to reported data since submission')
    expect($('table')).toHaveLength(0)
    expect($('a:contains("Download CSV")')).toHaveLength(0)
  })

  test('says why changes cannot be listed and keeps the reason and the source and latest links', async () => {
    stubReasons({
      flaggedBecause: { closedPeriodRestated: upload },
      changesSinceSubmission: {
        cannotCompare: 'its source submission has no row states',
        reportSource: {
          summaryLogId: 'sl-source',
          fileId: 'f0',
          submittedAt: null
        },
        latest: { summaryLogId: 'sl-latest', fileId: 'f', submittedAt: null }
      }
    })

    const { $ } = await load()

    expect($.text()).toContain(
      "Can't list the changes: its source submission has no row states."
    )
    expect($.text()).toContain('19 November 2026 at 12:26pm')
    expect(
      $(`a[href="${REGISTRATION_URL}/summary-logs/sl-source"]`)
    ).toHaveLength(1)
    expect(
      $(`a[href="${REGISTRATION_URL}/summary-logs/sl-latest"]`)
    ).toHaveLength(1)
    expect($.text()).not.toContain('No changes to reported data')
  })

  test('says why changes cannot be listed when there is no latest summary log', async () => {
    stubReasons({
      flaggedBecause: { operatorRequested: operatorRequest },
      changesSinceSubmission: {
        cannotCompare: 'its source submission has no row states',
        latest: null
      }
    })

    const { $ } = await load()

    expect($.text()).toContain(
      "Can't list the changes: its source submission has no row states."
    )
    expect($('a[href*="summary-logs"]')).toHaveLength(0)
  })

  test('renders one table per present section with a row per changed field', async () => {
    stubReasons({
      flaggedBecause: { closedPeriodRestated: upload },
      changesSinceSubmission: withSections
    })

    const { $ } = await load()

    const captions = $('caption')
      .map((_, c) => $(c).text().trim())
      .get()
    expect(captions).toEqual([
      'Waste received',
      'Waste exported',
      'Repatriated',
      'Sent on'
    ])

    const received = $('table').first()
    const heads = received
      .find('th')
      .map((_, th) => $(th).text().trim())
      .get()
    expect(heads).toEqual(['Row ID', 'Change', 'Field', 'Before', 'After'])

    const rows = received
      .find('tbody tr')
      .toArray()
      .map((tr) =>
        $(tr)
          .find('td')
          .toArray()
          .map((td) => $(td).text().replace(/\s+/g, ' ').trim())
      )
    expect(rows).toEqual([
      [
        '1018',
        'Changed',
        'Activities carried out by supplier ACTIVITIES_CARRIED_OUT_BY_SUPPLIER',
        'BAILING',
        'BALING'
      ],
      [
        '1094',
        'Added',
        'Tonnage received for recycling TONNAGE_RECEIVED_FOR_RECYCLING',
        '',
        '10.91'
      ],
      [
        '1094',
        'Added',
        'NOT_IN_THE_HEADING_MAP NOT_IN_THE_HEADING_MAP',
        '',
        'x'
      ]
    ])
  })

  test('labels every kind of change', async () => {
    stubReasons({
      flaggedBecause: { closedPeriodRestated: upload },
      changesSinceSubmission: withSections
    })

    const { $ } = await load()

    const changes = $('tbody tr td:nth-child(2)')
      .map((_, td) => $(td).text().trim())
      .get()
    expect(changes).toEqual([
      'Changed',
      'Added',
      'Added',
      'Moved in',
      'Removed',
      'Moved out'
    ])
  })

  test('omits sections the backend did not return', async () => {
    stubReasons({
      flaggedBecause: { closedPeriodRestated: upload },
      changesSinceSubmission: {
        ...comparison,
        sections: { wasteSentOn: withSections.sections.wasteSentOn }
      }
    })

    const { $ } = await load()

    expect($('caption').text().trim()).toBe('Sent on')
  })

  test('offers the CSV download when there are row differences', async () => {
    stubReasons({
      flaggedBecause: { closedPeriodRestated: upload },
      changesSinceSubmission: withSections
    })

    const { $ } = await load()

    expect($('a:contains("Download CSV")').attr('href')).toBe(csvUrl)
  })

  test('sends an old-style path to the natural-key address', async () => {
    const { statusCode, headers } = await server.inject({
      method: 'GET',
      url: `${REGISTRATION_URL}/reports/2026/monthly/3/submissions/1/resubmission-reasons`,
      auth: authOptions
    })

    expect(statusCode).toBeGreaterThanOrEqual(statusCodes.found)
    expect(headers.location).toBe(pageUrl)
  })

  test('shows the not-found page when the backend has no flagged submission', async () => {
    stubReasons({ message: 'Not found' }, ACCREDITED, statusCodes.notFound)

    const { $, statusCode } = await load()

    expect(statusCode).toBe(statusCodes.notFound)
    expect($.text()).toContain('Page not found')
  })

  describe('CSV download', () => {
    test('has one line per changed field with the page labels and correct escaping', async () => {
      stubReasons({
        flaggedBecause: { closedPeriodRestated: upload },
        changesSinceSubmission: withSections
      })

      const { statusCode, headers, result } = await load(csvUrl)

      expect(statusCode).toBe(statusCodes.ok)
      expect(headers['content-type']).toContain('text/csv')
      expect(headers['content-disposition']).toBe(
        'attachment; filename="resubmission-reasons-2026-monthly-3.csv"'
      )
      expect(result).toBe(
        [
          '\uFEFFSection,Row ID,Change,Field,Before,After',
          'Waste received,1018,Changed,Activities carried out by supplier,BAILING,BALING',
          'Waste received,1094,Added,Tonnage received for recycling,,10.91',
          'Waste received,1094,Added,NOT_IN_THE_HEADING_MAP,,x',
          'Waste exported,2001,Moved in,Date of export,false,true',
          'Repatriated,3001,Removed,Gross weight,"a, ""b""\nc",',
          `Sent on,4001,Moved out,Net weight,'=SUM(A1),"{""odd"":1}"`
        ].join('\n')
      )
    })

    test('has only the header line when the changes cannot be listed', async () => {
      stubReasons({
        flaggedBecause: { operatorRequested: operatorRequest },
        changesSinceSubmission: {
          cannotCompare: 'its report records no source',
          latest: null
        }
      })

      const { result } = await load(csvUrl)

      expect(result).toBe('\uFEFFSection,Row ID,Change,Field,Before,After')
    })
  })
})
