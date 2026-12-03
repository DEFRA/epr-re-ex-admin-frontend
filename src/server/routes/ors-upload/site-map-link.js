/**
 * @import { OverseasSiteRow } from './overseas-sites-csv.js'
 */

/** @typedef {{ text: string, href: string }} MapLink */

const bingMaps = 'https://www.bing.com/maps'

const maxLatitude = 90
const maxLongitude = 180
const decimalPlaces = 6
const minutesPerDegree = 60
const secondsPerDegree = 3600
const earthRadiusMetres = 6371000
const metresPerKilometre = 1000
const metresRoundedTo = 10
const degreesPerHalfTurn = 180

/** Divisors of degrees, minutes and seconds. */
const unitsPerDegree = [1, minutesPerDegree, secondsPerDegree]

/** A number, or a hemisphere letter standing alone. */
const tokenPattern = /-?\d+(?:\.\d+)?|(?<![A-Za-z])[NSEW](?![A-Za-z])/g

/** @param {string} token */
const isHemisphere = (token) => /^[NSEW]$/.test(token)

/**
 * The tokens of each of the two coordinates: split after each hemisphere
 * letter, or one number each when there are none.
 *
 * @param {string[]} tokens
 */
const coordinateTokensOf = (tokens) => {
  if (!tokens.some(isHemisphere)) {
    return tokens.map((token) => [token])
  }
  /** @type {string[][]} */
  const coordinates = [[]]
  for (const token of tokens) {
    ;/** @type {string[]} */ (coordinates.at(-1)).push(token)
    if (isHemisphere(token)) {
      coordinates.push([])
    }
  }
  return coordinates.filter((coordinate) => coordinate.length)
}

/**
 * Signed decimal degrees from degrees, then optional minutes and seconds.
 *
 * @param {string[]} tokens
 */
const degreesOf = (tokens) => {
  const numbers = tokens.filter((token) => !isHemisphere(token))
  const hemisphere = tokens.find(isHemisphere) ?? ''
  if (numbers.length === 0 || numbers.length > unitsPerDegree.length) {
    return null
  }
  const sign = numbers[0].startsWith('-') || /[SW]/.test(hemisphere) ? -1 : 1
  const value = numbers.reduce(
    (sum, number, unit) =>
      sum + Math.abs(Number(number)) / unitsPerDegree[unit],
    0
  )
  return { value: sign * Number(value.toFixed(decimalPlaces)), hemisphere }
}

/**
 * Latitude and longitude as "lat,lng", from decimal or degrees, minutes and
 * seconds, or null when they cannot be read.
 *
 * @param {string | null | undefined} coordinates
 * @returns {string | null}
 */
export const pointOf = (coordinates) => {
  const parts = coordinateTokensOf(
    (coordinates ?? '').match(tokenPattern) ?? []
  ).map(degreesOf)
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return null
  }
  const [lat, lng] = /[EW]/.test(parts[0].hemisphere)
    ? [parts[1], parts[0]]
    : [parts[0], parts[1]]
  return Math.abs(lat.value) <= maxLatitude &&
    Math.abs(lng.value) <= maxLongitude
    ? `${lat.value},${lng.value}`
    : null
}

/**
 * A Bing Maps satellite view pinning a 2026 site and a candidate, or whichever
 * of them has coordinates that can be read.
 *
 * @param {OverseasSiteRow} site
 * @param {OverseasSiteRow} candidate
 * @returns {MapLink | null}
 */
export const satelliteMapLinkOf = (site, candidate) => {
  const pins = /** @type {[OverseasSiteRow, string][]} */ ([
    [site, '2026 site'],
    [candidate, 'Registration service site']
  ]).flatMap(([{ coordinates }, title]) => {
    const point = pointOf(coordinates)
    return point ? [{ point, title }] : []
  })
  if (pins.length === 0) {
    return null
  }
  const sp = pins
    .map(
      ({ point, title }) =>
        `point.${point.replace(',', '_')}_${encodeURIComponent(title)}`
    )
    .join('~')
  return {
    text:
      pins.length === 2
        ? 'Satellite map of both sites'
        : `Satellite map of the ${pins[0].title.toLowerCase()} only`,
    href: `${bingMaps}?sp=${sp}&style=h`
  }
}

/** @param {string} point - "lat,lng" */
const radiansOf = (point) =>
  point
    .split(',')
    .map((degrees) => (Number(degrees) * Math.PI) / degreesPerHalfTurn)

/**
 * The great-circle distance between two points, in metres.
 *
 * @param {string} a - "lat,lng"
 * @param {string} b - "lat,lng"
 */
export const metresBetween = (a, b) => {
  const [lat1, lng1] = radiansOf(a)
  const [lat2, lng2] = radiansOf(b)
  const h =
    Math.sin((lat2 - lat1) / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin((lng2 - lng1) / 2) ** 2
  return 2 * earthRadiusMetres * Math.asin(Math.sqrt(h))
}

const nearbyMetres = 5000

/**
 * Whether two sites lie within 5 km of each other, or null when either has no
 * coordinates.
 *
 * @param {Pick<OverseasSiteRow, 'coordinates'>} a
 * @param {Pick<OverseasSiteRow, 'coordinates'>} b
 */
export const isNearby = (a, b) => {
  const pointA = pointOf(a.coordinates)
  const pointB = pointOf(b.coordinates)
  if (!pointA || !pointB) {
    return null
  }
  return metresBetween(pointA, pointB) <= nearbyMetres
}

/** @param {number} metres */
export const distanceText = (metres) => {
  if (metres < metresRoundedTo) {
    return `Within ${metresRoundedTo} metres of each other`
  }
  return metres < metresPerKilometre
    ? `About ${Math.round(metres / metresRoundedTo) * metresRoundedTo} metres apart`
    : `About ${(metres / metresPerKilometre).toFixed(1)} km apart`
}

/**
 * A satellite map of a 2026 site and a candidate, and how far apart they are,
 * or null when neither has coordinates that can be read.
 *
 * @param {OverseasSiteRow} site
 * @param {OverseasSiteRow} candidate
 * @returns {{ mapLink: MapLink, distance: string } | null}
 */
export const coordinatesComparisonOf = (site, candidate) => {
  const mapLink = satelliteMapLinkOf(site, candidate)
  if (!mapLink) {
    return null
  }
  const sitePoint = pointOf(site.coordinates)
  const candidatePoint = pointOf(candidate.coordinates)
  if (!sitePoint) {
    return {
      mapLink,
      distance: 'No distance: the 2026 site has no coordinates that can be read'
    }
  }
  return {
    mapLink,
    distance: candidatePoint
      ? distanceText(metresBetween(sitePoint, candidatePoint))
      : 'No distance: the registration service site has no coordinates that can be read'
  }
}
