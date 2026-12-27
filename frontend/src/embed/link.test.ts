import {expect, it} from 'vitest'
import {embedCode, embedUrl, readEmbed} from './link'

it('reads the area and the language from the address', () => {
  expect(readEmbed('?terep=Alta-Badia&lang=en')).toEqual({slug: 'alta-badia', lang: 'en'})
})
it('leaves the language to the browser when none or an unknown one is asked for', () => {
  expect(readEmbed('?terep=flachau')).toEqual({slug: 'flachau'})
  expect(readEmbed('?terep=flachau&lang=de')).toEqual({slug: 'flachau'})
})
it('takes an address that is no name for none', () => {
  expect(readEmbed('').slug).toBeNull()
  expect(readEmbed('?terep=%3Cscript%3E').slug).toBeNull()
})
it('names the area by its short address, and reads its own address back', () => {
  const url = embedUrl('https://siterkep.hu/', {slug: 'kaprun-kitzsteinhorn-maiskogel', short: 'kitzsteinhorn'}, 'hu')
  expect(url).toBe('https://siterkep.hu/embed/?terep=kitzsteinhorn&lang=hu')
  expect(readEmbed(new URL(url).search)).toEqual({slug: 'kitzsteinhorn', lang: 'hu'})
})
it('writes one iframe whose attributes a name cannot break out of', () => {
  const code = embedCode('https://siterkep.hu/embed/?terep=a&lang=en', 'A "B" <i> & C', 500)
  expect(code).toBe('<iframe src="https://siterkep.hu/embed/?terep=a&amp;lang=en" title="A &quot;B&quot; &lt;i&gt; &amp; C" width="100%" height="500" style="border:0" loading="lazy"></iframe>')
})
