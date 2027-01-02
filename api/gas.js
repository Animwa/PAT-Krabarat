// Vercel Serverless Proxy untuk Google Apps Script Web App.
// Menyimpan URL asli /exec di Environment Variable server-side: GAS_WEBAPP_URL (Type: Secret).
// URL Apps Script tidak pernah dikirim ke browser maupun disimpan di repositori GitHub.

const MAX_BODY_BYTES = 256 * 1024;
const UPSTREAM_TIMEOUT_MS = 20000;
const ALLOWED_GET_ACTIONS = new Set(['health', 'authStatus', 'adminStatus']);

function getValidatedGasUrl() {
  const raw = String(process.env.GAS_WEBAPP_URL || '').trim();
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.hostname !== 'script.google.com') return null;
    if (!parsed.pathname.endsWith('/exec')) return null;
    if (parsed.username || parsed.password) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

async function readRequestBody(req) {
  if (typeof req.body === 'string') {
    if (Buffer.byteLength(req.body, 'utf8') > MAX_BODY_BYTES) {
      const err = new Error('PAYLOAD_TOO_LARGE');
      err.code = 'PAYLOAD_TOO_LARGE';
      throw err;
    }
    return req.body;
  }
  if (Buffer.isBuffer(req.body)) {
    if (req.body.length > MAX_BODY_BYTES) {
      const err = new Error('PAYLOAD_TOO_LARGE');
      err.code = 'PAYLOAD_TOO_LARGE';
      throw err;
    }
    return req.body.toString('utf8');
  }
  if (req.body && typeof req.body === 'object') {
    const serialized = JSON.stringify(req.body);
    if (Buffer.byteLength(serialized, 'utf8') > MAX_BODY_BYTES) {
      const err = new Error('PAYLOAD_TOO_LARGE');
      err.code = 'PAYLOAD_TOO_LARGE';
      throw err;
    }
    return serialized;
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > MAX_BODY_BYTES) {
      const err = new Error('PAYLOAD_TOO_LARGE');
      err.code = 'PAYLOAD_TOO_LARGE';
      throw err;
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function sendJson(res, status, payload) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.end(JSON.stringify(payload));
}

async function fetchWithTimeout(url, options) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }

  if (req.method !== 'POST' && req.method !== 'GET') {
    sendJson(res, 405, {
      ok: false,
      status: 'error',
      code: 'METHOD_NOT_ALLOWED',
      message: 'Metode HTTP tidak diizinkan.',
    });
    return;
  }

  const targetUrl = getValidatedGasUrl();
  if (!targetUrl) {
    sendJson(res, 500, {
      ok: false,
      status: 'error',
      code: 'CONFIG_ERROR',
      message: 'Konfigurasi server GAS_WEBAPP_URL belum tersedia atau tidak valid.',
    });
    return;
  }

  try {
    let upstream;
    if (req.method === 'GET') {
      const reqUrl = new URL(req.url || '/', 'http://localhost');
      const action = String(reqUrl.searchParams.get('action') || '').trim();
      if (!ALLOWED_GET_ACTIONS.has(action)) {
        sendJson(res, 403, {
          ok: false,
          status: 'error',
          code: 'ACCESS_REQUIRED',
          message: 'Aksi GET tidak diizinkan.',
        });
        return;
      }
      const urlObj = new URL(targetUrl);
      urlObj.searchParams.set('action', action);
      upstream = await fetchWithTimeout(urlObj.toString(), {
        method: 'GET',
        redirect: 'follow',
      });
    } else {
      const rawBody = await readRequestBody(req);
      if (!rawBody || Buffer.byteLength(rawBody, 'utf8') > MAX_BODY_BYTES) {
        sendJson(res, rawBody ? 413 : 400, {
          ok: false,
          status: 'error',
          code: rawBody ? 'PAYLOAD_TOO_LARGE' : 'INVALID_PAYLOAD',
          message: rawBody ? 'Ukuran permintaan terlalu besar.' : 'Permintaan kosong.',
        });
        return;
      }
      upstream = await fetchWithTimeout(targetUrl, {
        method: 'POST',
        redirect: 'follow',
        headers: {
          'Content-Type': 'text/plain;charset=utf-8',
        },
        body: rawBody,
      });
    }

    const text = await upstream.text();
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch {
      sendJson(res, 502, {
        ok: false,
        status: 'error',
        code: 'UPSTREAM_INVALID',
        message: 'Respons backend tidak valid.',
      });
      return;
    }

    sendJson(res, upstream.status >= 400 ? upstream.status : 200, parsed);
  } catch (err) {
    if (err && err.code === 'PAYLOAD_TOO_LARGE') {
      sendJson(res, 413, {
        ok: false,
        status: 'error',
        code: 'PAYLOAD_TOO_LARGE',
        message: 'Ukuran permintaan terlalu besar.',
      });
      return;
    }
    if (err && err.name === 'AbortError') {
      sendJson(res, 504, {
        ok: false,
        status: 'error',
        code: 'UPSTREAM_TIMEOUT',
        message: 'Server terlalu lama merespons. Silakan coba lagi.',
      });
      return;
    }
    sendJson(res, 502, {
      ok: false,
      status: 'error',
      code: 'UPSTREAM_ERROR',
      message: 'Gagal meneruskan permintaan ke server backend.',
    });
  }
};
