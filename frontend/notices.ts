// The licences of everything bundled into the site, written next to it as third-party-licenses.txt: MIT, ISC and BSD
// ask that the notice goes with every copy, and the build strips the comments that held it.
import {existsSync, readdirSync, readFileSync} from 'node:fs'
import {dirname, join} from 'node:path'
import type {Plugin} from 'vite'

/** The BSD licence's words, for packages that name it but leave the file out. */
const BSD3 = `Redistribution and use in source and binary forms, with or without modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the following disclaimer in the documentation and/or other materials provided with the distribution.

3. Neither the name of the copyright holder nor the names of its contributors may be used to endorse or promote products derived from this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.`

interface Found { name: string; version: string; license: string; text: string }

/** The folder of the npm package a module file belongs to, or null for the app's own files. */
export function packageDir(id: string): string | null {
  const m = /^(.*\/node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(id.replace(/\\/g, '/').replace(/^\0/, '').split('?')[0])
  return m ? m[1] : null
}

export function readPackage(dir: string): Found | null {
  if (!existsSync(join(dir, 'package.json'))) return null
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as {name: string; version: string; license?: string; author?: string | {name: string}; homepage?: string}
  const file = readdirSync(dir).find(f => /^(licen[sc]e|copying)/i.test(f))
  const author = typeof pkg.author === 'string' ? pkg.author : pkg.author?.name ?? `the ${pkg.name} authors`
  const named = pkg.license === 'BSD-3-Clause' ? `Copyright ${author} (${pkg.homepage ?? pkg.name})\n\n${BSD3}` : ''
  return {name: pkg.name, version: pkg.version, license: pkg.license ?? 'see the text', text: file ? readFileSync(join(dir, file), 'utf8').trim() : named}
}

const LINE = '\n\n' + '-'.repeat(72) + '\n\n'

export function noticesText(found: Found[], fonts: string): string {
  const parts = [...found].sort((a, b) => a.name.localeCompare(b.name))
    .map(p => `${p.name} ${p.version} (${p.license})\n\n${p.text || 'No licence text comes with this package.'}`)
  return ['This site is made with the software and fonts below. Each keeps its own licence.', ...parts, fonts.trim()].join(LINE) + '\n'
}

export function notices(): Plugin {
  return {
    name: 'third-party-notices',
    generateBundle(_options, bundle) {
      const dirs = new Set<string>()
      for (const c of Object.values(bundle)) {
        if (c.type !== 'chunk') continue
        for (const id of Object.keys(c.modules)) { const d = packageDir(id); if (d) dirs.add(d) }
      }
      const found = [...dirs].map(readPackage).filter((p): p is Found => p !== null)
      const fonts = readFileSync(join(dirname(new URL(import.meta.url).pathname), 'font-license.txt'), 'utf8')
      this.emitFile({type: 'asset', fileName: 'third-party-licenses.txt', source: noticesText(found, fonts)})
    },
  }
}
