// Tests that read source files (the project has no @types/node). Node 22+.
type Fs = {readFileSync(p: string): Uint8Array; readFileSync(p: string, enc: 'utf8'): string; readdirSync(p: string, o: {withFileTypes: true}): {name: string; isDirectory(): boolean}[]}
const fs = (globalThis as unknown as {process: {getBuiltinModule(n: string): unknown}}).process.getBuiltinModule('node:fs') as Fs

/** A file under frontend/, by path relative to it ('src/index.css'). */
export const readProjectFile = (rel: string): string => fs.readFileSync(decodeURIComponent(new URL('../' + rel, import.meta.url).pathname), 'utf8')

/** A file under frontend/ as bytes, for pictures. */
export const readProjectBytes = (rel: string): Uint8Array => fs.readFileSync(decodeURIComponent(new URL('../' + rel, import.meta.url).pathname))

/** Every .ts, .tsx and .mjs file under a folder of frontend/, as [relative path, text]. */
export function projectFiles(rel: string): [string, string][] {
    const out: [string, string][] = [];
    const walk = (r: string) => {
        for (const e of fs.readdirSync(decodeURIComponent(new URL('../' + r, import.meta.url).pathname), {withFileTypes: true})) {
            const p = `${r}/${e.name}`;
            if (e.isDirectory()) walk(p);
            else if (/\.(tsx?|mjs)$/.test(e.name)) out.push([p, readProjectFile(p)]);
        }
    };
    walk(rel);
    return out;
}
