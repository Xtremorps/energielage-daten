// Gemeinsamer HTTP-Abruf für alle Daten-Jobs: Zeitlimit, Wiederholung bei 429/5xx
// (mit Retry-After) und ein eindeutiger User-Agent (von THE vorgeschrieben).

export const USER_AGENT = 'energielage-daten/1.0 (+https://github.com/Xtremorps/energielage-daten)';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** Holt eine URL und gibt den Text zurück. Wirft bei Fehlern nach bis zu 4 Versuchen. */
export async function getText(url, { headers = {}, timeoutMs = 60_000, attempts = 4 } = {}) {
  for (let attempt = 1; ; attempt++) {
    let res;
    try {
      res = await fetch(url, {
        headers: { 'User-Agent': USER_AGENT, ...headers },
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      if (attempt >= attempts) throw new Error(`${new URL(url).host}: ${err.message}`);
      await wait(attempt * 5_000);
      continue;
    }
    if ((res.status === 429 || res.status >= 500) && attempt < attempts) {
      const retryAfter = Number(res.headers.get('retry-after'));
      await wait(Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter, 90) * 1000 : attempt * 10_000);
      continue;
    }
    if (!res.ok) {
      const err = new Error(`${new URL(url).host} antwortet mit HTTP ${res.status} (${url})`);
      err.status = res.status;
      throw err;
    }
    return res.text();
  }
}

export async function getJson(url, opts) {
  return JSON.parse(await getText(url, { ...opts, headers: { Accept: 'application/json', ...opts?.headers } }));
}
