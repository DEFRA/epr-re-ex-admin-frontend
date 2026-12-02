import { countryKeyOf, nameKeysOf, normalise } from './site-comparison-keys.js'
import { judgeDecisions, registrationOf } from './site-match-decisions.js'

/**
 * @import { OverseasSiteRow } from './overseas-sites-csv.js'
 * @import { RegistrationServiceSiteRow } from './controller.registration-service-download.js'
 * @import { CurrentDecision, SiteMatchDecision } from './site-match-decisions.js'
 */

/**
 * @typedef {{
 *   year: number,
 *   orsId: string | null,
 *   applicationReference: string | null,
 *   applicationStatus: string,
 *   accreditationNumber: string | null,
 *   siteId: number,
 *   selected: boolean
 * }} SiteApplication
 */

/**
 * What a registration service row says of the site itself, apart from the
 * application it is on.
 * @typedef {Omit<RegistrationServiceSiteRow, keyof SiteApplication>} SiteDetails
 */

/**
 * One site the registration service holds under a registration, with every
 * application it appears on. Its ORS ID is the one on its latest application.
 * A summary log can use any application in the latest year, so when those
 * applications give the site different ORS IDs, a person should check them.
 * @typedef {SiteDetails & {
 *   orsId: string | null,
 *   severalNumbers: boolean,
 *   applications: SiteApplication[]
 * }} RegistrationServiceSite
 */

/**
 * @typedef {'noConflictingDetails'
 *   | 'noConflictingDetailsUnderFormerName'
 *   | 'sameName'
 *   | 'sameFormerName'
 *   | 'sameAddressLine1'
 *   | 'sameOrsId'
 * } NearMatchReason
 */

/** @typedef {typeof fieldsComparedWhenBothHeld[number]} FieldComparedWhenBothHeld */

/**
 * A detail that stops two sites being the same site:
 * - overseasReprocessorName: they share no name, or one holds none
 * - destinationCountry: one holds no country, or they differ
 * - a field compared when both hold it: both hold it and it differs
 * - formerNameOnly: they share only a former name, and neither address line 1
 *   nor the town is held on both and agrees
 * @typedef {'overseasReprocessorName'
 *   | 'destinationCountry'
 *   | FieldComparedWhenBothHeld
 *   | 'formerNameOnly'
 * } Difference
 */

/**
 * A site on the other side that a person should compare with an unpaired one,
 * what stops the two being the same site, and the site it is already paired
 * with, if any.
 * @typedef {{
 *   reason: NearMatchReason,
 *   site: OverseasSiteRow,
 *   differences: Difference[],
 *   pairedWith: OverseasSiteRow | null
 * }} NearMatch
 */

/**
 * A registration service site in a 2026 site's registration that a person
 * could decide is that site: what it shares with it, if anything, what stops
 * the two being the same site, how many fields both hold and agree on, and the
 * 2026 site it is paired with, if any.
 * @typedef {{
 *   reason: NearMatchReason | null,
 *   site: RegistrationServiceSite,
 *   differences: Difference[],
 *   agreeingFields: number,
 *   pairedWith: OverseasSiteRow | null
 * }} Candidate
 */

/**
 * Two sites paired as the same site, by a person's decision or by the
 * automatic rules. A person should check a pair the rules made when a blank
 * field let a site be the same as several on the other side, when the sites
 * share only a former name, or when the re-ex site's decision is out of date.
 * @typedef {{
 *   reEx: OverseasSiteRow,
 *   registrationService: RegistrationServiceSite,
 *   decision: SiteMatchDecision | null,
 *   decisionOutOfDate: boolean,
 *   severalCandidates: boolean,
 *   formerName: boolean
 * }} SitePair
 */

/**
 * How a renumbered site can take re-ex's number back, given the registration
 * service site on its registration that already holds that number. The
 * registration service holds each number once per registration, so:
 * - free: nothing holds it
 * - clash: the site holding it is not itself renumbered, so it keeps it and a
 *   person must decide what that site gets
 * - chain: the site holding it moves to another number first
 * - swap: the sites pass their numbers round, so one needs a spare number
 *   while they move
 * - blocked: the sites holding it move in a chain that ends at a site keeping
 *   its number
 * @typedef {{ renumbering: 'free' }
 *   | { renumbering: 'clash', holder: RegistrationServiceSite }
 *   | {
 *       renumbering: 'chain' | 'swap',
 *       holder: RegistrationServiceSite,
 *       holderMovesTo: string
 *     }
 *   | {
 *       renumbering: 'blocked',
 *       keptBy: RegistrationServiceSite,
 *       keptNumber: string
 *     }
 * } NumberReturn
 */

/** @typedef {NumberReturn['renumbering']} Renumbering */

/** @typedef {SitePair & NumberReturn} RenumberedPair */

/**
 * @template S
 * @typedef {{ site: S, nearMatches: NearMatch[] }} UnpairedSite
 */

/**
 * A re-ex site left unpaired, with the registration service site in its
 * registration that keeps its number. The two are either different sites given
 * one number, or one site whose details differ, and a person must judge which.
 * @typedef {UnpairedSite<OverseasSiteRow> & {
 *   numberAlsoHeldBy: RegistrationServiceSite | null,
 *   decisionOutOfDate: boolean
 * }} UnpairedReExSite
 */

/**
 * A re-ex site a person decided has no counterpart, with the registration
 * service site in its registration that keeps its number.
 * @typedef {{
 *   site: OverseasSiteRow,
 *   decision: SiteMatchDecision,
 *   numberAlsoHeldBy: RegistrationServiceSite | null
 * }} NoCounterpartSite
 */

/**
 * A registration service site left unpaired, with the renumbered re-ex sites
 * whose number it keeps, each of which is a clash, and the unpaired re-ex sites
 * that also hold its number.
 * @typedef {UnpairedSite<RegistrationServiceSite> & {
 *   numberNeededBy: OverseasSiteRow[],
 *   numberAlsoHeldBy: OverseasSiteRow[]
 * }} UnpairedRegistrationServiceSite
 */

/**
 * Every 2026 site in a registration the registration service holds sites for
 * is given each of those sites as a candidate, most likely first.
 * @typedef {{
 *   candidates: Map<OverseasSiteRow, Candidate[]>,
 *   sameNumber: SitePair[],
 *   differentNumber: RenumberedPair[],
 *   reExOnly: UnpairedReExSite[],
 *   noCounterpart: NoCounterpartSite[],
 *   registrationServiceOnly: UnpairedRegistrationServiceSite[]
 * }} OverseasSiteMatches
 */

/**
 * @typedef {{
 *   orsId: string | null,
 *   overseasReprocessorName: OverseasSiteRow['overseasReprocessorName'],
 *   addressLine1: OverseasSiteRow['addressLine1'],
 *   countryKey: string,
 *   nameKeys: string[],
 *   line1Key: string,
 *   townKey: string,
 *   keysComparedWhenBothHeld: string[],
 *   detailsKey: string | null
 * }} Comparable
 */

/**
 * @template S
 * A site with what it is compared on, and every number it has held.
 * @typedef {{ site: S, key: Comparable, numbers: string[] }} KeyedSite
 */

/**
 * The fields that tell two sites apart only when both hold them. The
 * registration service holds no postcode or region today, so for now only the
 * others can tell sites apart.
 */
const fieldsComparedWhenBothHeld = /** @type {const} */ ([
  'addressLine1',
  'addressLine2',
  'cityOrTown',
  'stateProvinceOrRegion',
  'postcode',
  'packagingWasteCategory'
])

/**
 * What a site is compared on. Its details key is what the copies of one
 * registration service site share across applications, and it uses the
 * site's current name, not a former one. A site with neither a name nor an
 * address line 1 has no details to share.
 *
 * @param {OverseasSiteRow} site
 * @returns {Comparable}
 */
const comparable = (site) => {
  const countryKey = countryKeyOf(site.destinationCountry)
  const nameKeys = nameKeysOf(site.overseasReprocessorName)
  const [currentNameKey] = nameKeys
  const line1Key = normalise(site.addressLine1)
  return {
    orsId: site.orsId ?? null,
    overseasReprocessorName: site.overseasReprocessorName,
    addressLine1: site.addressLine1,
    countryKey,
    nameKeys,
    line1Key,
    townKey: normalise(site.cityOrTown),
    keysComparedWhenBothHeld: fieldsComparedWhenBothHeld.map((field) =>
      normalise(site[field])
    ),
    detailsKey:
      currentNameKey || line1Key
        ? [countryKey, currentNameKey, line1Key].join('|')
        : null
  }
}

/**
 * How two sites share a name: under the current name of both, or only under a
 * former name one of them gives.
 *
 * @param {Comparable} a
 * @param {Comparable} b
 * @returns {'current' | 'former' | null}
 */
const sharedNameOf = (a, b) => {
  const [currentKey] = a.nameKeys
  if (currentKey !== '' && currentKey === b.nameKeys[0]) {
    return 'current'
  }
  return a.nameKeys.some((key) => key !== '' && b.nameKeys.includes(key))
    ? 'former'
    : null
}

/**
 * @param {string} key
 * @param {string} other
 */
const bothHeldAndAgree = (key, other) => key !== '' && key === other

/**
 * @param {string} key
 * @param {string} other
 */
const bothHeldAndDiffer = (key, other) =>
  key !== '' && other !== '' && key !== other

/**
 * @param {boolean} differs
 * @param {Difference} difference
 * @returns {Difference[]}
 */
const differenceWhere = (differs, difference) => (differs ? [difference] : [])

/**
 * What stops a re-ex site and a registration service site being the same
 * site, how they share a name, and how many fields both hold and agree on. They must both hold the name and the
 * country, and agree on them. A former name is weaker evidence, so a pair under
 * one also needs address line 1 or the town held on both and agreeing. The
 * registration service often leaves address fields blank, so any other field
 * tells them apart only when both hold it.
 *
 * @param {Comparable} a
 * @param {Comparable} b
 * @returns {{ sharedName: 'current' | 'former' | null, differences: Difference[], agreeingFields: number }}
 */
const comparisonOf = (a, b) => {
  const sharedName = sharedNameOf(a, b)
  const corroborated =
    sharedName !== 'former' ||
    bothHeldAndAgree(a.line1Key, b.line1Key) ||
    bothHeldAndAgree(a.townKey, b.townKey)
  const differences = [
    ...differenceWhere(sharedName === null, 'overseasReprocessorName'),
    ...differenceWhere(
      !bothHeldAndAgree(a.countryKey, b.countryKey),
      'destinationCountry'
    ),
    ...fieldsComparedWhenBothHeld.filter((_, field) =>
      bothHeldAndDiffer(
        a.keysComparedWhenBothHeld[field],
        b.keysComparedWhenBothHeld[field]
      )
    ),
    ...differenceWhere(!corroborated, 'formerNameOnly')
  ]
  const agreeingFields = [
    sharedName !== null,
    bothHeldAndAgree(a.countryKey, b.countryKey),
    ...a.keysComparedWhenBothHeld.map((key, field) =>
      bothHeldAndAgree(key, b.keysComparedWhenBothHeld[field])
    )
  ].filter(Boolean).length
  return { sharedName, differences, agreeingFields }
}

/**
 * Whether a re-ex site and a registration service site are the same site,
 * and how they share a name.
 *
 * @param {Comparable} a
 * @param {Comparable} b
 * @returns {'current' | 'former' | null}
 */
const sameSiteUnder = (a, b) => {
  const { sharedName, differences } = comparisonOf(a, b)
  return differences.length ? null : sharedName
}

/**
 * @param {Comparable} a
 * @param {Comparable} b
 */
const isSameSite = (a, b) => sameSiteUnder(a, b) !== null

/**
 * Whether two sites have held a number in common on any application. A site
 * with no number shares none.
 *
 * @param {KeyedSite<unknown>} a
 * @param {KeyedSite<unknown>} b
 */
const sharesNumber = (a, b) =>
  a.numbers.some((number) => b.numbers.includes(number))

/** @type {[NearMatchReason, (a: KeyedSite<unknown>, b: KeyedSite<unknown>) => boolean][]} */
const nearMatchTests = [
  ['noConflictingDetails', (a, b) => sameSiteUnder(a.key, b.key) === 'current'],
  [
    'noConflictingDetailsUnderFormerName',
    (a, b) => sameSiteUnder(a.key, b.key) === 'former'
  ],
  ['sameName', (a, b) => sharedNameOf(a.key, b.key) === 'current'],
  ['sameFormerName', (a, b) => sharedNameOf(a.key, b.key) === 'former'],
  [
    'sameAddressLine1',
    (a, b) => bothHeldAndAgree(a.key.line1Key, b.key.line1Key)
  ],
  ['sameOrsId', sharesNumber]
]

/**
 * Each site on the other side that shares something with this one, under the
 * strongest reason it shares, with what stops the two being the same site.
 *
 * @template {OverseasSiteRow} S
 * @param {KeyedSite<unknown>} site
 * @param {KeyedSite<S>[]} others
 * @param {Map<KeyedSite<S>, KeyedSite<OverseasSiteRow>>} partners - each paired site on the other side to its partner
 * @returns {NearMatch[]}
 */
const nearMatchesOf = (site, others, partners) =>
  others.flatMap((other) => {
    const found = nearMatchTests.find(([, test]) => test(site, other))
    return found
      ? [
          {
            reason: found[0],
            site: other.site,
            differences: comparisonOf(site.key, other.key).differences,
            pairedWith: partners.get(other)?.site ?? null
          }
        ]
      : []
  })

/**
 * How likely a candidate is to be the site, most likely lowest: the candidate
 * already paired with the site, then an unpaired one, then one paired with
 * another site.
 *
 * @param {OverseasSiteRow} site
 * @param {OverseasSiteRow | null} pairedWith
 */
const pairingRank = (site, pairedWith) => {
  if (pairedWith === site) {
    return 0
  }
  return pairedWith === null ? 1 : 2
}

/** @param {NearMatchReason | null} reason */
const reasonRank = (reason) => {
  const rank = nearMatchTests.findIndex(([tested]) => tested === reason)
  return rank === -1 ? nearMatchTests.length : rank
}

/**
 * Every registration service site in a 2026 site's registration, most likely
 * first: by the strongest thing it shares with the site, then by how many
 * fields agree, then by whether it is paired.
 *
 * @param {KeyedSite<OverseasSiteRow>} site
 * @param {KeyedSite<RegistrationServiceSite>[]} registrationServiceSites
 * @param {Map<KeyedSite<RegistrationServiceSite>, KeyedSite<OverseasSiteRow>>} partners - each paired registration service site to its partner
 * @returns {Candidate[]}
 */
const candidatesOf = (site, registrationServiceSites, partners) =>
  registrationServiceSites
    .map((other) => {
      const found = nearMatchTests.find(([, test]) => test(site, other))
      const { differences, agreeingFields } = comparisonOf(site.key, other.key)
      return {
        reason: found ? found[0] : null,
        site: other.site,
        differences,
        agreeingFields,
        pairedWith: partners.get(other)?.site ?? null
      }
    })
    .sort(
      (a, b) =>
        reasonRank(a.reason) - reasonRank(b.reason) ||
        b.agreeingFields - a.agreeingFields ||
        pairingRank(site.site, a.pairedWith) -
          pairingRank(site.site, b.pairedWith)
    )

/**
 * The site's copy that one application holds is the same site as another's
 * when their details are the same, whatever their numbers. A copy with no
 * details to compare is the same site only as a copy with its number, and a
 * copy with neither is a site of its own.
 *
 * @param {RegistrationServiceSiteRow} row
 * @param {number} rowIndex
 */
const siteOf = (row, rowIndex) => {
  const { detailsKey } = comparable(row)
  if (detailsKey !== null) {
    return `${registrationOf(row)}#details#${detailsKey}`
  }
  return row.orsId
    ? `${registrationOf(row)}#number#${row.orsId}`
    : `${registrationOf(row)}#row#${rowIndex}`
}

/**
 * The application from the latest year, and the last listed within a year.
 *
 * @param {SiteApplication[]} applications
 */
const latestOf = (applications) =>
  applications.reduce(
    (latest, application) =>
      application.year >= latest.year ? application : latest,
    applications[0]
  )

/**
 * @param {RegistrationServiceSiteRow} row
 * @param {'approved' | 'withdrawn' | 'rejected'} status
 */
const isOnApplicationWithStatus = ({ applicationStatus }, status) =>
  applicationStatus.toLowerCase() === status

/**
 * Which application a site's copy is on. The registration service may give an
 * application no reference, so copies with none are taken to be on one
 * application per year.
 *
 * @param {Pick<SiteApplication, 'year' | 'applicationReference'>} application
 */
const applicationOf = ({ year, applicationReference }) =>
  `${year}|${applicationReference ?? ''}`

/** @param {RegistrationServiceSiteRow} row */
const registrationYearOf = (row) => `${registrationOf(row)}#${row.year}`

/**
 * A test of whether a row is on the kind of application being looked for.
 * @typedef {(row: RegistrationServiceSiteRow) => boolean} ApplicationKind
 */

/**
 * The application of a kind that each registration lists last in each year.
 *
 * @param {RegistrationServiceSiteRow[]} rows
 * @param {ApplicationKind} isOfKind
 * @returns {ApplicationKind} whether a row is on that application
 */
const newestApplicationOf = (rows, isOfKind) => {
  /** @type {Map<string, string | null>} */
  const newestReferences = new Map(
    rows
      .filter(isOfKind)
      .map((row) => [registrationYearOf(row), row.applicationReference])
  )
  return (row) =>
    isOfKind(row) &&
    newestReferences.get(registrationYearOf(row)) === row.applicationReference
}

/** @type {ApplicationKind} */
const isLive = (row) => !isOnApplicationWithStatus(row, 'withdrawn')

/** @type {ApplicationKind} */
const isGranted = (row) =>
  isOnApplicationWithStatus(row, 'approved') &&
  Boolean(row.accreditationNumber?.trim())

/**
 * The rows on the applications a summary log can use, for each registration
 * and year. That is the granted accreditation the registration service serves,
 * which is its newest approved application with an accreditation number, and
 * the newest application that was not withdrawn, unless it was refused.
 *
 * @param {RegistrationServiceSiteRow[]} rows
 * @returns {RegistrationServiceSiteRow[]}
 */
const rowsOnUsableApplications = (rows) => {
  const isOnLiveApplication = newestApplicationOf(rows, isLive)
  const isOnGrantedApplication = newestApplicationOf(rows, isGranted)
  return rows.filter(
    (row) =>
      isOnGrantedApplication(row) ||
      (isOnLiveApplication(row) && !isOnApplicationWithStatus(row, 'rejected'))
  )
}

/**
 * A registration service row with its place in the list.
 * @typedef {{ row: RegistrationServiceSiteRow, rowIndex: number }} ListedRow
 */

/**
 * The rows of each application in each registration, the applications in the
 * order the registration service first lists them.
 *
 * @param {RegistrationServiceSiteRow[]} rows
 * @returns {ListedRow[][]}
 */
const rowsByApplication = (rows) => {
  /** @type {Map<string, ListedRow[]>} */
  const applications = new Map()
  for (const [rowIndex, row] of rows.entries()) {
    const application = `${registrationOf(row)}#${applicationOf(row)}`
    const listedRows = applications.get(application) ?? []
    listedRows.push({ row, rowIndex })
    applications.set(application, listedRows)
  }
  return [...applications.values()]
}

/**
 * @param {RegistrationServiceSite} site
 * @param {SiteApplication} copy
 */
const hasHeldNumberOf = (site, copy) =>
  copy.orsId !== null && numbersHeldBy(site).includes(copy.orsId)

/**
 * The site a copy belongs to, among the sites that share its details. An
 * application holds each site once, so a site already on the copy's
 * application is another site. A site that has held the copy's number comes
 * first.
 *
 * @param {RegistrationServiceSite[]} sites
 * @param {SiteApplication} copy
 */
const siteOfCopy = (sites, copy) => {
  const candidates = sites.filter(
    (site) =>
      !site.applications.some(
        (application) => applicationOf(application) === applicationOf(copy)
      )
  )
  return (
    candidates.find((site) => hasHeldNumberOf(site, copy)) ?? candidates.at(0)
  )
}

/**
 * Splits a row into the site and its copy on the row's application.
 *
 * @param {RegistrationServiceSiteRow} row
 * @returns {{ site: SiteDetails, copy: SiteApplication }}
 */
const copyOf = (row) => {
  const {
    year,
    orsId,
    applicationReference,
    applicationStatus,
    accreditationNumber,
    siteId,
    selected,
    ...site
  } = row
  /** @type {SiteApplication} */
  const copy = {
    year,
    orsId: orsId ?? null,
    applicationReference,
    applicationStatus,
    accreditationNumber: accreditationNumber ?? null,
    siteId,
    selected
  }
  return { site, copy }
}

/**
 * The site with the number on its latest application, and whether its
 * applications in that year give it several.
 *
 * @param {Omit<RegistrationServiceSite, 'orsId' | 'severalNumbers'>} site
 * @returns {RegistrationServiceSite}
 */
const withLatestNumber = (site) => {
  const latest = latestOf(site.applications)
  const latestNumbers = new Set(
    site.applications
      .filter(({ year }) => year === latest.year)
      .map(({ orsId }) => orsId)
  )
  return {
    ...site,
    orsId: latest.orsId,
    severalNumbers: latestNumbers.size > 1
  }
}

/**
 * The one site that a person decided the copies are, with the details of the
 * first copy.
 *
 * @param {RegistrationServiceSiteRow[]} rows - at least one
 * @returns {RegistrationServiceSite}
 */
const siteOfDecidedCopies = (rows) => {
  const copies = rows.map(copyOf)
  return withLatestNumber({
    ...copies[0].site,
    applications: copies.map(({ copy }) => copy)
  })
}

/**
 * Collapses each site's copies into one site. Within an application, the
 * copies a site has held the number of are placed first, so a copy with no
 * such site cannot take the site another copy belongs to.
 *
 * @param {RegistrationServiceSiteRow[]} rows
 * @returns {RegistrationServiceSite[]}
 */
const collapseApplications = (rows) => {
  /** @type {Map<string, RegistrationServiceSite[]>} */
  const sitesByKey = new Map()
  for (const applicationRows of rowsByApplication(rows)) {
    const copies = applicationRows.map(({ row, rowIndex }) => {
      const key = siteOf(row, rowIndex)
      const { site, copy } = copyOf(row)
      const heldBefore = (sitesByKey.get(key) ?? []).some((held) =>
        hasHeldNumberOf(held, copy)
      )
      return { key, site, copy, heldBefore }
    })
    for (const { key, site, copy } of [
      ...copies.filter(({ heldBefore }) => heldBefore),
      ...copies.filter(({ heldBefore }) => !heldBefore)
    ]) {
      const sites = sitesByKey.get(key) ?? []
      const collapsed = siteOfCopy(sites, copy)
      if (collapsed) {
        collapsed.applications.push(copy)
      } else {
        sites.push({
          ...site,
          orsId: null,
          severalNumbers: false,
          applications: [copy]
        })
      }
      sitesByKey.set(key, sites)
    }
  }
  return [...sitesByKey.values()].flat().map(withLatestNumber)
}

/**
 * Every number a site has held.
 * @template S
 * @typedef {(site: S) => string[]} NumbersHeld
 */

/** @type {NumbersHeld<OverseasSiteRow>} */
const numberOf = (site) => (site.orsId ? [site.orsId] : [])

/** @type {NumbersHeld<RegistrationServiceSite>} */
const numbersHeldBy = (site) => [
  ...new Set(site.applications.flatMap(numberOf))
]

/**
 * A site with no number sorts after the numbered sites.
 *
 * @param {KeyedSite<unknown>} a
 * @param {KeyedSite<unknown>} b
 */
const byOrsId = (a, b) =>
  Number(a.key.orsId === null) - Number(b.key.orsId === null) ||
  (a.key.orsId ?? '').localeCompare(b.key.orsId ?? '')

/**
 * @template {OverseasSiteRow} S
 * @param {S[]} sites
 * @param {NumbersHeld<S>} numbersOf
 * @returns {Map<string, KeyedSite<S>[]>}
 */
const byRegistration = (sites, numbersOf) => {
  /** @type {Map<string, KeyedSite<S>[]>} */
  const registrations = new Map()
  for (const site of sites) {
    const registration = registrationOf(site)
    registrations.set(registration, [
      ...(registrations.get(registration) ?? []),
      { site, key: comparable(site), numbers: numbersOf(site) }
    ])
  }
  for (const keyedSites of registrations.values()) {
    keyedSites.sort(byOrsId)
  }
  return registrations
}

/**
 * The site in a registration that holds each number. A site holds every number
 * it has held on any application, so several sites can have held one number.
 * The site whose latest application carries it holds it then, and otherwise
 * the first renumbered site to have held it, then the first of the rest.
 *
 * @param {Map<KeyedSite<OverseasSiteRow>, KeyedSite<RegistrationServiceSite>>} renumbered - re-ex site to its partner
 * @param {KeyedSite<RegistrationServiceSite>[]} registrationServiceSites - every site the registration service holds in the registration
 * @returns {Map<string | null, RegistrationServiceSite>}
 */
const holdersIn = (renumbered, registrationServiceSites) => {
  /** @type {Map<string | null, RegistrationServiceSite>} */
  const holders = new Map()
  /**
   * @param {string[]} numbers
   * @param {RegistrationServiceSite} site
   */
  const holdAll = (numbers, site) => {
    for (const number of numbers) {
      if (!holders.has(number)) {
        holders.set(number, site)
      }
    }
  }
  for (const { site } of registrationServiceSites) {
    holdAll(numberOf(site), site)
  }
  for (const { numbers, site } of [
    ...renumbered.values(),
    ...registrationServiceSites
  ]) {
    holdAll(numbers, site)
  }
  return holders
}

/**
 * The re-ex number each registration service number moves to. A site gives up
 * every number it holds when it takes re-ex's. A site paired with a re-ex site
 * that has no number has nothing to move to, so it keeps its own.
 *
 * @param {Map<KeyedSite<OverseasSiteRow>, KeyedSite<RegistrationServiceSite>>} renumbered - re-ex site to its partner
 * @param {Map<string | null, RegistrationServiceSite>} holders - from holdersIn
 * @returns {Map<string | null, string>}
 */
const numberMovesIn = (renumbered, holders) => {
  /** @type {Map<string | null, string>} */
  const moves = new Map()
  for (const [reExSite, partner] of renumbered) {
    const movesTo = reExSite.key.orsId
    for (const number of partner.numbers) {
      if (movesTo !== null && holders.get(number) === partner.site) {
        moves.set(number, movesTo)
      }
    }
  }
  return moves
}

/**
 * @callback RenumberedPairBuilder
 * @param {KeyedSite<OverseasSiteRow>} reExSite
 * @param {KeyedSite<RegistrationServiceSite>} partner
 * @param {SitePair} pair - the two sites as a pair
 * @returns {RenumberedPair}
 */

/**
 * Builds each renumbered pair in a registration from its sites as a pair,
 * adding how it takes re-ex's number back, found by following the sites that
 * hold each number in turn.
 *
 * @param {Map<string | null, RegistrationServiceSite>} holders - from holdersIn
 * @param {Map<string | null, string>} numberMoves - from numberMovesIn
 * @returns {RenumberedPairBuilder}
 */
const renumberedPairsIn = (holders, numberMoves) => {
  /**
   * Follows the sites holding each number from `number` until the numbers run
   * free, come back to a number the `start` site holds, or reach a site that keeps
   * its number. A loop that misses `start` needs re-ex to give two sites one
   * number, and ends the chain.
   *
   * @param {string[]} start
   * @param {string} number
   * @returns {'chain' | 'swap' | { keptBy: RegistrationServiceSite, keptNumber: string }}
   */
  const endOfChain = (start, number) => {
    const seen = new Set()
    let next = number
    while (!start.includes(next)) {
      const holder = holders.get(next)
      const onward = numberMoves.get(next)
      if (!holder || seen.has(next)) {
        return 'chain'
      }
      if (onward === undefined) {
        return { keptBy: holder, keptNumber: next }
      }
      seen.add(next)
      next = onward
    }
    return 'swap'
  }

  /**
   * @param {KeyedSite<OverseasSiteRow>} reExSite
   * @param {KeyedSite<RegistrationServiceSite>} partner
   * @returns {NumberReturn}
   */
  const numberReturnOf = (reExSite, partner) => {
    const holder = holders.get(reExSite.key.orsId)
    const holderMovesTo = numberMoves.get(reExSite.key.orsId)
    if (!holder) {
      return { renumbering: 'free' }
    }
    if (holderMovesTo === undefined) {
      return { renumbering: 'clash', holder }
    }
    const end = endOfChain(
      partner.numbers.filter((number) => holders.get(number) === partner.site),
      holderMovesTo
    )
    return typeof end === 'string'
      ? { renumbering: end, holder, holderMovesTo }
      : { renumbering: 'blocked', ...end }
  }

  return (reExSite, partner, pair) => ({
    ...pair,
    ...numberReturnOf(reExSite, partner)
  })
}

/**
 * Whether either site of a pair is the same site as more than one site on the
 * other side of its registration.
 *
 * @param {KeyedSite<OverseasSiteRow>[]} reExSites
 * @param {KeyedSite<RegistrationServiceSite>[]} registrationServiceSites
 */
const severalCandidatesIn = (reExSites, registrationServiceSites) => {
  /**
   * @param {Comparable} site
   * @param {KeyedSite<unknown>[]} others
   */
  const candidatesOf = (site, others) =>
    others.filter((other) => isSameSite(site, other.key)).length

  /**
   * @param {KeyedSite<OverseasSiteRow>} reExSite
   * @param {KeyedSite<RegistrationServiceSite>} partner
   */
  return (reExSite, partner) =>
    candidatesOf(reExSite.key, registrationServiceSites) > 1 ||
    candidatesOf(partner.key, reExSites) > 1
}

/**
 * Pairs the sites of one registration that are the same site. Where several
 * sites could pair, sites that share a number pair first. A blank field lets a
 * site be the same as several on the other side, so a site moves to another
 * partner when that lets one more site pair.
 *
 * @param {KeyedSite<OverseasSiteRow>[]} reExSites
 * @param {KeyedSite<RegistrationServiceSite>[]} registrationServiceSites
 */
const pairSitesIn = (reExSites, registrationServiceSites) => {
  /** @type {Map<KeyedSite<OverseasSiteRow>, KeyedSite<RegistrationServiceSite>>} */
  const pairs = new Map()
  /** @param {boolean} keepsNumber */
  const pairWhere = (keepsNumber) => {
    const paired = new Set(pairs.values())
    const candidates = registrationServiceSites.filter((s) => !paired.has(s))
    /** @type {Map<KeyedSite<RegistrationServiceSite>, KeyedSite<OverseasSiteRow>>} */
    const partnerOf = new Map()
    /**
     * @param {KeyedSite<OverseasSiteRow>} r
     * @param {Set<KeyedSite<RegistrationServiceSite>>} tried
     * @returns {boolean}
     */
    const findPartner = (r, tried) =>
      candidates.some((s) => {
        if (
          tried.has(s) ||
          !isSameSite(r.key, s.key) ||
          sharesNumber(r, s) !== keepsNumber
        ) {
          return false
        }
        tried.add(s)
        const holder = partnerOf.get(s)
        if (holder && !findPartner(holder, tried)) {
          return false
        }
        partnerOf.set(s, r)
        pairs.set(r, s)
        return true
      })
    for (const r of reExSites.filter((site) => !pairs.has(site))) {
      findPartner(r, new Set())
    }
  }
  pairWhere(true)
  pairWhere(false)
  return pairs
}

/**
 * The registration service sites a person decided, each with the re-ex site it
 * is, and the rows left for the automatic rules. A decided copy is taken out
 * of those rows, so the rules cannot give it to another site.
 *
 * @param {Map<OverseasSiteRow, CurrentDecision>} current
 * @param {RegistrationServiceSiteRow[]} usableRows
 */
const decidedSitesOf = (current, usableRows) => {
  /** @type {Map<RegistrationServiceSite, OverseasSiteRow>} */
  const decidedSites = new Map()
  /** @type {Set<RegistrationServiceSiteRow>} */
  const decidedCopies = new Set()
  for (const [reExRow, { copies }] of current) {
    if (copies.length) {
      decidedSites.set(siteOfDecidedCopies(copies), reExRow)
      copies.forEach((copy) => decidedCopies.add(copy))
    }
  }
  return {
    decidedSites,
    undecidedRows: usableRows.filter((row) => !decidedCopies.has(row))
  }
}

/**
 * Matches re-ex's overseas sites to the registration service's within each
 * registration, where the registration service's numbers are unique. A
 * person's decision that still holds pairs its site first, or says it has no
 * counterpart. The automatic rules then pair the rest only when they are the
 * same site, whatever their numbers. Every site left unpaired lists the sites
 * on the other side a person should compare it with. Only applications a
 * summary log can use count, unless a person chose a copy on another, and a
 * registration with none of them is left out, since its sites will get the
 * right number when it applies.
 *
 * @param {OverseasSiteRow[]} reExRows
 * @param {RegistrationServiceSiteRow[]} registrationServiceRows - one row per site on each application
 * @param {SiteMatchDecision[]} [decisions] - every person's decision
 * @returns {OverseasSiteMatches}
 */
export const matchOverseasSites = (
  reExRows,
  registrationServiceRows,
  decisions = []
) => {
  const { current, stale } = judgeDecisions(
    decisions,
    reExRows,
    registrationServiceRows
  )
  const { decidedSites, undecidedRows } = decidedSitesOf(
    current,
    rowsOnUsableApplications(registrationServiceRows)
  )
  const reEx = byRegistration(reExRows, numberOf)
  const registrationService = byRegistration(
    [...collapseApplications(undecidedRows), ...decidedSites.keys()],
    numbersHeldBy
  )

  /** @type {OverseasSiteMatches} */
  const matches = {
    candidates: new Map(),
    sameNumber: [],
    differentNumber: [],
    reExOnly: [],
    noCounterpart: [],
    registrationServiceOnly: []
  }

  const registrations = [...registrationService].sort(([a], [b]) =>
    a.localeCompare(b)
  )
  for (const [registration, registrationServiceSites] of registrations) {
    const reExSites = reEx.get(registration) ?? []

    /** @type {Map<KeyedSite<OverseasSiteRow>, KeyedSite<RegistrationServiceSite>>} */
    const decidedPairs = new Map()
    for (const s of registrationServiceSites) {
      const r = reExSites.find(({ site }) => site === decidedSites.get(s.site))
      if (r) {
        decidedPairs.set(r, s)
      }
    }
    const noCounterpart = reExSites.filter(
      ({ site }) => current.get(site)?.copies.length === 0
    )
    const undecidedReExSites = reExSites.filter(
      ({ site }) => !current.has(site)
    )
    const undecidedRegistrationServiceSites = registrationServiceSites.filter(
      ({ site }) => !decidedSites.has(site)
    )
    const pairs = new Map([
      ...decidedPairs,
      ...pairSitesIn(undecidedReExSites, undecidedRegistrationServiceSites)
    ])
    const unpairedReExSites = () => reExSites.filter((site) => !pairs.has(site))

    const renumbered = new Map(
      [...pairs].filter(([r, s]) => !sharesNumber(r, s))
    )
    const holders = holdersIn(renumbered, registrationServiceSites)
    const numberMoves = numberMovesIn(renumbered, holders)
    const renumberedPair = renumberedPairsIn(holders, numberMoves)
    const hasSeveralCandidates = severalCandidatesIn(
      undecidedReExSites,
      undecidedRegistrationServiceSites
    )
    for (const [r, s] of pairs) {
      const decided = decidedPairs.has(r)
      /** @type {SitePair} */
      const pair = {
        reEx: r.site,
        registrationService: s.site,
        decision: current.get(r.site)?.decision ?? null,
        decisionOutOfDate: stale.has(r.site),
        severalCandidates: !decided && hasSeveralCandidates(r, s),
        formerName: !decided && sameSiteUnder(r.key, s.key) === 'former'
      }
      if (renumbered.has(r)) {
        matches.differentNumber.push(renumberedPair(r, s, pair))
      } else {
        matches.sameNumber.push(pair)
      }
    }

    /**
     * The site that keeps a re-ex site's number. A site moving on to another
     * number frees it.
     * @param {KeyedSite<OverseasSiteRow>} r
     */
    const keeperOf = (r) =>
      numberMoves.has(r.key.orsId) ? undefined : holders.get(r.key.orsId)

    const partnersOfRegistrationService = new Map(
      [...pairs].map(([r, s]) => [s, r])
    )
    for (const r of reExSites) {
      matches.candidates.set(
        r.site,
        candidatesOf(r, registrationServiceSites, partnersOfRegistrationService)
      )
    }
    for (const r of unpairedReExSites()) {
      const decision = current.get(r.site)?.decision
      if (decision) {
        matches.noCounterpart.push({
          site: r.site,
          decision,
          numberAlsoHeldBy: keeperOf(r) ?? null
        })
      } else {
        matches.reExOnly.push({
          site: r.site,
          nearMatches: nearMatchesOf(
            r,
            registrationServiceSites,
            partnersOfRegistrationService
          ),
          numberAlsoHeldBy: keeperOf(r) ?? null,
          decisionOutOfDate: stale.has(r.site)
        })
      }
    }
    /**
     * The re-ex sites whose number a registration service site keeps.
     * @param {KeyedSite<OverseasSiteRow>[]} candidates
     * @param {RegistrationServiceSite} holder
     */
    const numbersKeptBy = (candidates, holder) =>
      candidates.filter((r) => keeperOf(r) === holder).map(({ site }) => site)
    for (const s of registrationServiceSites.filter(
      (site) => !partnersOfRegistrationService.has(site)
    )) {
      matches.registrationServiceOnly.push({
        site: s.site,
        nearMatches: nearMatchesOf(
          s,
          reExSites.filter((site) => !noCounterpart.includes(site)),
          pairs
        ),
        numberNeededBy: numbersKeptBy([...renumbered.keys()], s.site),
        numberAlsoHeldBy: numbersKeptBy(unpairedReExSites(), s.site)
      })
    }
  }

  return matches
}
