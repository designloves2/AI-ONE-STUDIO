// Node's fetch gives up after 300 s without response headers, whatever its signal says. A model that thinks first can take longer:
// those requests go through node:http. Only what the LLM calls use of the answer is here (ok, status, statusText, json()).
import http from 'node:http';
import https from 'node:https';

export function longFetch(url, { method = 'GET', headers = {}, body } = {}, timeoutMs = 600_000) {
  if (timeoutMs < 300_000) return fetch(url, { method, headers, body, signal: AbortSignal.timeout(timeoutMs) });
  return new Promise((resolve, reject) => {
    const data = body == null ? null : Buffer.from(body);
    const req = (url.startsWith('https:') ? https : http).request(url, {
      method, headers: { ...headers, ...(data ? { 'content-length': data.length } : {}) }, signal: AbortSignal.timeout(timeoutMs),
    }, (res) => {
      const parts = [];
      res.on('data', (c) => parts.push(c));
      res.on('error', fail);
      res.on('end', () => resolve({
        ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, statusText: res.statusMessage ?? '',
        json: async () => JSON.parse(Buffer.concat(parts).toString('utf8')),
      }));
    });
    // the same errors as fetch: TimeoutError, or the system's code in `cause`
    function fail(e) { reject(e.name === 'AbortError' ? Object.assign(new Error('timed out'), { name: 'TimeoutError' }) : Object.assign(new Error(e.message), { cause: e })); }
    req.on('error', fail);
    req.end(data);
  });
}
