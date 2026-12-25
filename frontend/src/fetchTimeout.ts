/** Fetches json and gives up after `ms`, so that a request nobody answers ends in an error and not in "Loading" for ever. */
export async function fetchJson(url: string, ms: number, init: RequestInit = {}, fetchFn: typeof fetch = fetch): Promise<unknown> {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(new Error(`${url}: no answer in ${ms} ms`)), ms);
    try {
        const res = await fetchFn(url, {...init, signal: abort.signal});
        if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
        return await res.json();
    } finally {
        clearTimeout(timer);
    }
}
