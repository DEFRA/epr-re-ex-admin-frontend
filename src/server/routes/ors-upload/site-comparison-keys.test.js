import {
  companyPrefixes,
  companySuffixes,
  countryAliases,
  countryKeyOf,
  nameKeyOf,
  normalise
} from './site-comparison-keys.js'

describe('site comparison keys', () => {
  describe('normalise', () => {
    test('Should ignore case, whitespace and punctuation', () => {
      expect(normalise('  12,  Mill-Road. ')).toBe('12millroad')
    })

    test('Should ignore accents, however the accented letter is encoded', () => {
      const composed = 'Türkiye'.normalize('NFC')
      const decomposed = 'Türkiye'.normalize('NFD')

      expect(normalise(composed)).toBe('turkiye')
      expect(normalise(decomposed)).toBe('turkiye')
    })

    test('Should keep marks that change a letter rather than accent it, such as Japanese voicing marks', () => {
      expect(normalise('ガワ')).not.toBe(normalise('カワ'))
    })

    test('Should keep a Cyrillic letter that only looks like an accented one', () => {
      expect(normalise('й')).not.toBe(normalise('и'))
    })

    test('Should treat a missing value as blank', () => {
      expect(normalise(null)).toBe('')
      expect(normalise(undefined)).toBe('')
    })
  })

  describe('countryKeyOf', () => {
    test.each([
      ['USA', 'United States'],
      ['U.S.A.', 'United States'],
      ['United States of America', 'United States'],
      ['UK', 'United Kingdom'],
      ['Great Britain', 'United Kingdom'],
      ['UAE', 'United Arab Emirates'],
      ['Türkiye', 'Turkey'],
      ['Holland', 'Netherlands'],
      ['Viet Nam', 'Vietnam'],
      ['Czechia', 'Czech Republic'],
      ['Ivory Coast', "Côte d'Ivoire"],
      ["Cote d'Ivoire", "Côte d'Ivoire"],
      ['Republic of Korea', 'South Korea'],
      ['Russian Federation', 'Russia'],
      ['Republic of Ireland', 'Ireland'],
      ['Eire', 'Ireland'],
      ['Slovak Republic', 'Slovakia'],
      ['Korea, Republic of', 'South Korea'],
      ['Taiwan, Province of China', 'Taiwan'],
      ['Myanmar (Burma)', 'Myanmar'],
      ['Republic of Türkiye', 'Turkey'],
      ['Kingdom of the Netherlands', 'Netherlands'],
      ['The UK', 'United Kingdom'],
      ['The United States', 'United States']
    ])('Should treat %s as the same country as %s', (alias, country) => {
      expect(countryKeyOf(alias)).toBe(countryKeyOf(country))
    })

    test('Should keep countries that are not aliases of each other apart', () => {
      expect(countryKeyOf('North Korea')).not.toBe(countryKeyOf('South Korea'))
      expect(countryKeyOf('Congo (Republic)')).not.toBe(
        countryKeyOf('Congo (Democratic Republic)')
      )
    })

    test('Should compare a country with no alias by its normalised name', () => {
      expect(countryKeyOf(' INDIA ')).toBe(countryKeyOf('India'))
    })

    test('Should keep a country that is only the word "The"', () => {
      expect(countryKeyOf('The')).toBe('the')
    })

    test('Should treat a missing country as blank', () => {
      expect(countryKeyOf(null)).toBe('')
    })
  })

  describe('countryAliases', () => {
    test('Should give each alias one country, so no alias is ambiguous', () => {
      const aliases = Object.values(countryAliases).flat().map(normalise)

      expect(new Set(aliases).size).toBe(aliases.length)
    })

    test('Should never list a country as an alias of another', () => {
      const countries = Object.keys(countryAliases).map(normalise)
      const aliases = Object.values(countryAliases).flat().map(normalise)

      expect(aliases.filter((alias) => countries.includes(alias))).toEqual([])
    })
  })

  describe('nameKeyOf', () => {
    test.each([
      'Bengal Steelworks Ltd',
      'Bengal Steelworks Limited',
      'Bengal Steelworks Ltd.',
      'Bengal Steelworks, Ltd',
      'Bengal Steelworks Pvt. Ltd.',
      'Bengal Steelworks Private Limited',
      'Bengal Steelworks Co., Ltd.',
      'Bengal Steelworks & Co',
      'Bengal Steelworks LLC',
      'Bengal Steelworks Inc.',
      'Bengal Steelworks Corp',
      'Bengal Steelworks GmbH',
      'Bengal Steelworks S.A.',
      'Bengal Steelworks SAS',
      'Bengal Steelworks S.R.L.',
      'Bengal Steelworks S.p.A.',
      'Bengal Steelworks B.V.',
      'Bengal Steelworks N.V.',
      'Bengal Steelworks Sdn. Bhd.',
      'Bengal Steelworks A.Ş.',
      'Bengal Steelworks PLC',
      'PT Bengal Steelworks',
      'P.T. Bengal Steelworks Tbk',
      'Bengal Steelworks.Ltd',
      'PT.Bengal Steelworks',
      'Bengal Steelworks A/S',
      'Bengal Steelworks Pvt. Limited',
      'Bengal Steelworks Private Ltd',
      'Bengal Steelworks Pte. Ltd.',
      'Bengal Steelworks Ltd. Şti.',
      'Bengal Steelworks Sp. z o.o.',
      'Bengal Steelworks JSC',
      'Bengal Steelworks GmbH & Co. KG',
      'Bengal Steelworks Ltda',
      'Bengal Steelworks s.r.o.'
    ])('Should treat %s as the same name without its company form', (name) => {
      expect(nameKeyOf(name)).toBe(nameKeyOf('Bengal Steelworks'))
    })

    test('Should strip a company form only as a whole word', () => {
      expect(nameKeyOf('Bengal Steelworks Taco')).not.toBe(
        nameKeyOf('Bengal Steelworks Ta')
      )
      expect(nameKeyOf('Bengal Steelworks Saltd')).toBe('bengalsteelworkssaltd')
    })

    test('Should strip a company form only at the end of a name, or a prefix form only at the start', () => {
      expect(nameKeyOf('Ltd Bengal Steelworks')).toBe('ltdbengalsteelworks')
      expect(nameKeyOf('Bengal Co Steelworks')).toBe('bengalcosteelworks')
      expect(nameKeyOf('Bengal Steelworks PT')).toBe('bengalsteelworkspt')
    })

    test('Should keep the last word of a name that is nothing but company forms', () => {
      expect(nameKeyOf('Limited')).toBe('limited')
      expect(nameKeyOf('PT Ltd')).toBe('ltd')
      expect(nameKeyOf('Co LLC')).toBe(nameKeyOf('Co'))
    })

    test('Should ignore case, punctuation and accents as the other fields do', () => {
      expect(nameKeyOf("  O'NEILL Récupération  ")).toBe(
        nameKeyOf('ONeill Recuperation')
      )
    })

    test('Should treat a missing name as blank', () => {
      expect(nameKeyOf(null)).toBe('')
    })
  })

  describe('companySuffixes and companyPrefixes', () => {
    test('Should hold each company form once', () => {
      const forms = [...companySuffixes, ...companyPrefixes].map(normalise)

      expect(new Set(forms).size).toBe(forms.length)
    })
  })
})
