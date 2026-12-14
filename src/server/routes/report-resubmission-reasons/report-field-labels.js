/**
 * Readable labels for the report field paths the backend's resubmission check
 * compares (REPORTED_DATA_FIELDS). A whole block appears when one side lacks it.
 * @type {Record<string, string>}
 */
export const REPORT_FIELD_LABELS = {
  recyclingActivity: 'Recycling activity',
  'recyclingActivity.suppliers': 'Supplier details',
  'recyclingActivity.totalTonnageReceived': 'Total tonnage received',
  exportActivity: 'Export activity',
  'exportActivity.overseasSites': 'Overseas sites',
  'exportActivity.unapprovedOverseasSites': 'Unapproved overseas sites',
  'exportActivity.totalTonnageExported': 'Total tonnage exported',
  'exportActivity.tonnageRefusedAtDestination':
    'Tonnage refused at destination',
  'exportActivity.tonnageStoppedDuringExport': 'Tonnage stopped during export',
  'exportActivity.totalTonnageRefusedOrStopped':
    'Total tonnage refused or stopped',
  'exportActivity.tonnageRepatriated': 'Tonnage repatriated',
  wasteSent: 'Waste sent on',
  'wasteSent.tonnageSentToReprocessor': 'Tonnage sent to reprocessor',
  'wasteSent.tonnageSentToExporter': 'Tonnage sent to exporter',
  'wasteSent.tonnageSentToAnotherSite': 'Tonnage sent to another site',
  'wasteSent.finalDestinations': 'Final destinations'
}
