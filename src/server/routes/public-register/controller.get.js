import {
  defaultReportYear,
  reportUrlForYear,
  reportYears,
  yearItems
} from '#server/common/helpers/report-year.js'

export const publicRegisterPath = '/public-register'

export const publicRegisterGetController = {
  async handler(request, h) {
    const { years, year } = await reportYears(request)
    if (year === undefined) {
      return h.redirect(
        reportUrlForYear(publicRegisterPath, defaultReportYear(years))
      )
    }

    const errorMessage = request.yar.get('error')
    await request.yar.clear('error')

    const pageTitle = request.route.settings.app.pageTitle

    const viewContext = {
      pageTitle,
      heading: 'Public register',
      year,
      yearItems: yearItems({ years, year })
    }

    if (errorMessage) {
      viewContext.error = errorMessage
    }

    return h.view('routes/public-register/index', viewContext)
  }
}
