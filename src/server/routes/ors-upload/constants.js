export const orsUploadRoutes = {
  list: '/overseas-sites',
  matches: '/overseas-sites/matches',
  decide: '/overseas-sites/matches/decide',
  decideSite: '/overseas-sites/matches/decide/{registrationNumber}/{orsId}',
  decideSiteFlag:
    '/overseas-sites/matches/decide/{registrationNumber}/{orsId}/flag',
  decideSiteClearFlag:
    '/overseas-sites/matches/decide/{registrationNumber}/{orsId}/flag/clear',
  decideSiteClearDecision:
    '/overseas-sites/matches/decide/{registrationNumber}/{orsId}/decision/clear',
  orsIdChanges: '/overseas-sites/matches/ors-id-changes',
  registrationServiceDownload: '/overseas-sites/registration-service',
  uploads: '/overseas-sites/imports',
  uploadStatus: '/overseas-sites/imports/{importId}'
}
