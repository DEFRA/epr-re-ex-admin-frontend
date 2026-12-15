import * as cheerio from 'cheerio'

import { siteDifferencesHtml } from './site-differences.js'

/**
 * @import { OverseasSiteRow } from '#server/routes/ors-upload/overseas-sites-csv.js'
 */

/**
 * @param {Partial<OverseasSiteRow>} details
 * @returns {OverseasSiteRow}
 */
const site = (details) => ({
  orgId: 500049,
  registrationNumber: 'R26ER5000490001ST',
  accreditationNumber: null,
  packagingWasteCategory: 'steel',
  orsId: '001',
  destinationCountry: 'India',
  overseasReprocessorName: 'Bengal Steelworks',
  addressLine1: '12 Mill Road',
  addressLine2: null,
  cityOrTown: 'Kolkata',
  stateProvinceOrRegion: null,
  postcode: null,
  coordinates: null,
  validFrom: null,
  ...details
})

/**
 * Each bullet's text, and the characters marked in each side's value.
 *
 * @param {string} html
 * @returns {{ text: string, reEx: string[], registrationService: string[] }[]}
 */
const bullets = (html) => {
  const $ = cheerio.load(html)
  return $('ul.govuk-list--bullet > li')
    .toArray()
    .map((item) => ({
      text: $(item).text(),
      reEx: $(item)
        .find('del .app-site-differences__changed')
        .toArray()
        .map((changed) => $(changed).text()),
      registrationService: $(item)
        .find('ins .app-site-differences__changed')
        .toArray()
        .map((changed) => $(changed).text())
    }))
}

describe('siteDifferencesHtml', () => {
  test('Should give one bullet per differing field, re-ex value removed and the registration service value added, each marked by a sign and for a screen reader', () => {
    const html = siteDifferencesHtml(
      [site({}), site({ addressLine1: '14 Mill Road', cityOrTown: 'Howrah' })],
      ['addressLine1', 'cityOrTown']
    )

    expect(bullets(html)).toEqual([
      {
        text: 'Address line 1: −re-ex has 12 Mill Road +registration service has 14 Mill Road',
        reEx: ['2'],
        registrationService: ['4']
      },
      {
        text: 'Town: −re-ex has Kolkata +registration service has Howrah',
        reEx: ['Kolkata'],
        registrationService: ['Howrah']
      }
    ])
    const $ = cheerio.load(html)
    expect($('del [aria-hidden="true"]').first().text()).toBe('−')
    expect($('ins [aria-hidden="true"]').first().text()).toBe('+')
    expect($('del .govuk-visually-hidden').first().text()).toBe('re-ex has ')
    expect($('ins .govuk-visually-hidden').first().text()).toBe(
      'registration service has '
    )
  })

  test('Should show a value one side does not hold as blank, with no characters marked', () => {
    const html = siteDifferencesHtml(
      [site({ postcode: '700001' }), site({ postcode: '' })],
      ['postcode']
    )

    expect(bullets(html)).toEqual([
      {
        text: 'Postcode: −re-ex has 700001 +registration service has blank',
        reEx: [],
        registrationService: []
      }
    ])
    expect(cheerio.load(html)('ins .app-site-differences__blank').text()).toBe(
      'blank'
    )
  })

  test('Should show a value holding only spaces as blank, as matching treats it', () => {
    const html = siteDifferencesHtml(
      [site({ postcode: '  ' }), site({ postcode: '700001' })],
      ['postcode']
    )

    expect(bullets(html).map(({ text }) => text)).toEqual([
      'Postcode: −re-ex has blank +registration service has 700001'
    ])
  })

  test('Should explain a former name only after showing address line 1 and the town, each once', () => {
    const html = siteDifferencesHtml(
      [site({}), site({ addressLine1: '4 Port Lane', cityOrTown: null })],
      ['addressLine1', 'formerNameOnly']
    )

    expect(bullets(html).map(({ text }) => text)).toEqual([
      'Address line 1: −re-ex has 12 Mill Road +registration service has 4 Port Lane',
      'Town: −re-ex has Kolkata +registration service has blank',
      'Former name only, with no agreeing address line 1 or town'
    ])
  })

  test('Should escape the values a service holds', () => {
    const html = siteDifferencesHtml(
      [site({}), site({ overseasReprocessorName: 'Bengal <Steel>' })],
      ['overseasReprocessorName']
    )

    expect(bullets(html)).toEqual([
      {
        text: 'Name: −re-ex has Bengal Steelworks +registration service has Bengal <Steel>',
        reEx: ['works'],
        registrationService: ['<', '>']
      }
    ])
  })
})
