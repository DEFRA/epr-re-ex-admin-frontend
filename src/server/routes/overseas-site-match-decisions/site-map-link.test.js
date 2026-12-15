import {
  coordinatesComparisonOf,
  distanceText,
  metresBetween,
  pointOf,
  satelliteMapLinkOf
} from './site-map-link.js'

/**
 * @import { OverseasSiteRow } from '#server/routes/ors-upload/overseas-sites-csv.js'
 */

/** @param {string | null} coordinates */
const siteAt = (coordinates) => /** @type {OverseasSiteRow} */ ({ coordinates })

describe('pointOf', () => {
  test.each([
    ['52.5200,13.4050', '52.52,13.405'],
    ['-33.8688, 151.2093', '-33.8688,151.2093'],
    ['22.5726°N  88.3639° E', '22.5726,88.3639'],
    ['34.6037° S, 58.3816° W', '-34.6037,-58.3816'],
    ['12° 34\' 56.78" N, 98° 7\' 6.54" E', '12.582439,98.118483'],
    ['45°12\'34.5"N 67°08\'09.0"E', '45.209583,67.135833'],
    ['88.3639° E, 22.5726° N', '22.5726,88.3639']
  ])('Should read %s as %s', (coordinates, point) => {
    expect(pointOf(coordinates)).toBe(point)
  })

  test.each([
    ['nothing', null],
    ['blank', ''],
    ['a single number', '52.52'],
    ['three numbers', '1, 2, 3'],
    ['a latitude past the pole', '91, 10'],
    ['a longitude past the date line', '10, 181'],
    ['hemispheres with no degrees', 'N, E'],
    ['a first coordinate with no degrees', 'N 88.3639 E'],
    ['a second coordinate with no degrees', '22.5726 N E'],
    ['capitalised words', 'NEAR THE DOCKS 1'],
    ['more than degrees, minutes and seconds', '1 2 3 4 N, 5 E'],
    ['words', 'near the docks']
  ])('Should read no point from %s', (_, coordinates) => {
    expect(pointOf(coordinates)).toBeNull()
  })
})

describe('satelliteMapLinkOf', () => {
  test('Should pin both sites on one satellite map', () => {
    expect(
      satelliteMapLinkOf(siteAt('52.52, 13.405'), siteAt('-52.53, -13.41'))
    ).toEqual({
      text: 'Satellite map of both sites',
      href: 'https://www.bing.com/maps?sp=point.52.52_13.405_2026%20site~point.-52.53_-13.41_Registration%20service%20site&style=h'
    })
  })

  test('Should pin only the 2026 site when the candidate has no readable coordinates', () => {
    expect(satelliteMapLinkOf(siteAt('52.52, 13.405'), siteAt(null))).toEqual({
      text: 'Satellite map of the 2026 site only',
      href: 'https://www.bing.com/maps?sp=point.52.52_13.405_2026%20site&style=h'
    })
  })

  test('Should pin only the candidate when the 2026 site has no readable coordinates', () => {
    expect(
      satelliteMapLinkOf(siteAt('unknown'), siteAt('52.53, 13.41'))
    ).toEqual({
      text: 'Satellite map of the registration service site only',
      href: 'https://www.bing.com/maps?sp=point.52.53_13.41_Registration%20service%20site&style=h'
    })
  })

  test('Should offer no map when neither site has readable coordinates', () => {
    expect(satelliteMapLinkOf(siteAt(null), siteAt(''))).toBeNull()
  })
})

describe('metresBetween', () => {
  test('Should measure a degree of latitude as about 111 km', () => {
    expect(Math.round(metresBetween('0,0', '1,0'))).toBe(111195)
  })

  test('Should measure no distance between a point and itself', () => {
    expect(metresBetween('22.5893,88.3472', '22.5893,88.3472')).toBe(0)
  })
})

describe('distanceText', () => {
  test.each([
    [4, 'Within 10 metres of each other'],
    [10, 'About 10 metres apart'],
    [204, 'About 200 metres apart'],
    [996, 'About 1000 metres apart'],
    [1000, 'About 1.0 km apart'],
    [3449, 'About 3.4 km apart']
  ])('Should describe %s metres as "%s"', (metres, text) => {
    expect(distanceText(metres)).toBe(text)
  })
})

describe('coordinatesComparisonOf', () => {
  test('Should give the map of both sites and how far apart they are', () => {
    expect(coordinatesComparisonOf(siteAt('0, 0'), siteAt('0.001, 0'))).toEqual(
      {
        mapLink: expect.objectContaining({
          text: 'Satellite map of both sites'
        }),
        distance: 'About 110 metres apart'
      }
    )
  })

  test('Should say there is no distance when the 2026 site has no coordinates', () => {
    expect(coordinatesComparisonOf(siteAt(null), siteAt('0, 0'))).toEqual({
      mapLink: expect.objectContaining({
        text: 'Satellite map of the registration service site only'
      }),
      distance: 'No distance: the 2026 site has no coordinates that can be read'
    })
  })

  test('Should say there is no distance when the candidate has no coordinates', () => {
    expect(
      coordinatesComparisonOf(siteAt('0, 0'), siteAt('somewhere'))?.distance
    ).toBe(
      'No distance: the registration service site has no coordinates that can be read'
    )
  })

  test('Should give nothing when neither site has coordinates', () => {
    expect(coordinatesComparisonOf(siteAt(null), siteAt(null))).toBeNull()
  })
})
