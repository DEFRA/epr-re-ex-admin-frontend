export const orsUploadRoutes = {
  list: '/overseas-sites',
  matches: '/overseas-sites/matches',
  decide: '/overseas-sites/matches/decide',
  decideSite: '/overseas-sites/matches/decide/{registrationNumber}/{orsId}',
  orsIdChanges: '/overseas-sites/matches/ors-id-changes',
  apply: '/overseas-sites/matches/ors-id-changes/apply',
  applyRegistration:
    '/overseas-sites/matches/ors-id-changes/apply/{registrationNumber}',
  sendRegistrationAgain:
    '/overseas-sites/matches/ors-id-changes/apply/{registrationNumber}/send-again',
  registrationServiceDownload: '/overseas-sites/registration-service',
  uploads: '/overseas-sites/imports',
  uploadStatus: '/overseas-sites/imports/{importId}'
}
