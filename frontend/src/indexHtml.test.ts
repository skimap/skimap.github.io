import {describe, expect, it} from 'vitest'
import {readProjectBytes, readProjectFile} from './testSupport'

/** Width and height from the frame header of a JPEG. */
function jpegSize(bytes: Uint8Array): [number, number] {
  const b = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  for (let i = 2; i < b.byteLength;) {
    const marker = b.getUint8(i + 1)
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return [b.getUint16(i + 7), b.getUint16(i + 5)]
    i += 2 + b.getUint16(i + 2)
  }
  throw new Error('no frame header')
}

describe('index.html, as a shared link shows it', () => {
  const html = readProjectFile('index.html')
  const title = 'siterkep.hu: milyen meredek valójában?'
  const description = 'Sípályák valódi meredeksége, síelők felvett síelős napjaiból. A tiéd is felkerülhet.'

  it('is in Hungarian', () => {
    expect(html).toContain('<html lang="hu">')
  })
  it.each([
    ['name="description"', description],
    ['property="og:title"', title],
    ['property="og:description"', description],
    ['property="og:type"', 'website'],
    ['property="og:url"', 'https://siterkep.hu/'],
    ['property="og:image"', 'https://siterkep.hu/share.jpg'],
    ['property="og:image:width"', '1200'],
    ['property="og:image:height"', '630'],
    ['property="og:locale"', 'hu_HU'],
    ['name="twitter:card"', 'summary_large_image'],
  ])('%s says %s', (attr, content) => {
    expect(html).toContain(`<meta ${attr} content="${content}" />`)
  })
  it('describes the picture in words', () => {
    expect(html).toMatch(/<meta property="og:image:alt" content="[^"]{20,}" \/>/)
  })
  it.each(['share.jpg', 'share-en.jpg'])('has the picture %s, in the size it names and light enough to load at once', file => {
    const picture = readProjectBytes(`public/${file}`)
    expect(jpegSize(picture)).toEqual([1200, 630])
    expect(picture.byteLength).toBeLessThanOrEqual(300_000)
  })
})
