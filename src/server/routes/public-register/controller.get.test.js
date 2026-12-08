import { vi } from 'vitest'
import { publicRegisterGetController } from './controller.get.js'

vi.mock('#server/common/helpers/fetch-waste-record-years.js', () => ({
  fetchWasteRecordYears: vi.fn().mockResolvedValue(['2026', '2025'])
}))

describe('public-register GET controller', () => {
  let mockRequest
  let mockH

  const yearItems = [
    { value: '2026', text: '2026', selected: false },
    { value: '2025', text: '2025', selected: true }
  ]

  beforeEach(() => {
    vi.clearAllMocks()

    mockRequest = {
      query: { year: '2025' },
      yar: {
        get: vi.fn().mockReturnValue(null),
        clear: vi.fn().mockResolvedValue(undefined)
      },
      route: {
        settings: {
          app: { pageTitle: 'Public register' }
        }
      }
    }

    mockH = {
      view: vi.fn().mockReturnValue('rendered-view'),
      redirect: vi.fn().mockReturnValue('redirect-response')
    }
  })

  test('Should render the page for the asked year', async () => {
    await publicRegisterGetController.handler(mockRequest, mockH)

    expect(mockH.view).toHaveBeenCalledWith('routes/public-register/index', {
      pageTitle: 'Public register',
      heading: 'Public register',
      year: '2025',
      yearItems
    })
  })

  test.each([{ year: undefined }, { year: '2019' }])(
    'Should redirect to a year the register can be shown for when the URL asks for $year',
    async ({ year }) => {
      mockRequest.query = { year }

      const result = await publicRegisterGetController.handler(
        mockRequest,
        mockH
      )

      expect(mockH.redirect).toHaveBeenCalledWith(
        expect.stringMatching(/^\/public-register\?year=202[56]$/)
      )
      expect(mockH.view).not.toHaveBeenCalled()
      expect(result).toBe('redirect-response')
    }
  )

  test('Should read and clear flash error message', async () => {
    await publicRegisterGetController.handler(mockRequest, mockH)

    expect(mockRequest.yar.get).toHaveBeenCalledWith('error')
    expect(mockRequest.yar.clear).toHaveBeenCalledWith('error')
  })

  test('Should include error in context when flash error exists', async () => {
    const mockError = 'Failed to generate public register'
    mockRequest.yar.get.mockReturnValue(mockError)

    await publicRegisterGetController.handler(mockRequest, mockH)

    expect(mockH.view).toHaveBeenCalledWith('routes/public-register/index', {
      pageTitle: 'Public register',
      heading: 'Public register',
      year: '2025',
      yearItems,
      error: mockError
    })
  })
})
