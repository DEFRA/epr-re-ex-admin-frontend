import { config } from '#config/config.js'
import { HttpResponse, http, server as mswServer } from '#vite/setup-msw.js'

const backendUrl = config.get('eprBackendUrl')

export const stubListResponse = (rows = []) => {
  const backendCalls = []

  mswServer.use(
    http.get(`${backendUrl}/v1/admin/overseas-sites`, ({ request }) => {
      const url = new URL(request.url)
      backendCalls.push(url)
      const isAllRequest = url.searchParams.get('all') === 'true'

      if (isAllRequest) {
        return HttpResponse.json({
          rows,
          pagination: {
            page: 1,
            pageSize: rows.length || 50,
            totalItems: rows.length,
            totalPages: rows.length ? 1 : 0,
            hasNextPage: false,
            hasPreviousPage: false
          }
        })
      }

      return HttpResponse.json({
        rows,
        pagination: {
          page: 1,
          pageSize: 50,
          totalItems: rows.length,
          totalPages: rows.length ? 1 : 0,
          hasNextPage: false,
          hasPreviousPage: false
        }
      })
    })
  )

  return backendCalls
}

export const mockRows = [
  {
    orgId: 500001,
    registrationNumber: 'R25SR5000010001PA',
    accreditationNumber: 'ACC5000010001',
    orsId: '001',
    packagingWasteCategory: 'paper',
    destinationCountry: 'France',
    overseasReprocessorName: 'Alpha Reprocessor',
    addressLine1: '1 Rue de Test',
    addressLine2: null,
    cityOrTown: 'Paris',
    stateProvinceOrRegion: null,
    postcode: null,
    coordinates: null,
    validFrom: '2025-04-01T00:00:00.000Z'
  }
]
