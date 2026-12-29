// The server half of the KYC example. No packages needed: Node.js 20.6 or later.
//
//   POST /kyc/start   gives the app its one-time codes (nonces)
//   POST /kyc/finish  checks what the app sends back and decides
//
// The phone never decides. Anyone can change an app on their own phone, so the answer is made here.
import crypto from 'node:crypto';
import http from 'node:http';
import { pathToFileURL } from 'node:url';

const VERIFY_URL = 'https://api.verisinfra.com/v1/sdk/verify-result';
const COMPARE_URL = 'https://compare.verisinfra.com/v1/compare/base64';
const SESSION_MS = 10 * 60 * 1000;      // a signed result is accepted for 10 minutes
const MAX_BODY = 15 * 1024 * 1024;

const sha256 = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');

/** What the phone signed. Only read this after Veris has checked the signature. */
function readToken(token) {
  try { return JSON.parse(Buffer.from(String(token).split('.')[1], 'base64url').toString('utf8')); } catch { return {}; }
}

export function createKyc({ licenseKey, fetch = globalThis.fetch, now = Date.now }) {
  // Kept in memory to stay short. In your app, keep sessions in your database, tied to the signed-in user.
  const sessions = new Map();

  function start() {
    for (const [id, s] of sessions) if (now() - s.createdAt > SESSION_MS) sessions.delete(id);
    const session = { id: crypto.randomUUID(), scanNonce: crypto.randomUUID(), captureNonce: crypto.randomUUID(), createdAt: now() };
    sessions.set(session.id, session);
    return { session_id: session.id, init_nonce: crypto.randomUUID(), scan_nonce: session.scanNonce, capture_nonce: session.captureNonce };
  }

  /** Asks Veris whether a signed result is genuine, unused, and made for the nonce we gave out. */
  async function checkSigned(token, product, nonce) {
    const res = await fetch(VERIFY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ license_key: licenseKey, token, product }),
      signal: AbortSignal.timeout(10_000),
    });
    const body = await res.json().catch(() => ({}));
    const reason = body.reason || body.error || 'UNVERIFIED';
    // Veris checks the signature of a sandbox result, then refuses it on purpose. With your own sandbox key that
    // means "wired up correctly", so this example carries on. With a live key it is refused like anything else.
    const sandbox = licenseKey.startsWith('veris_sandbox_') && reason === 'SANDBOX_RESULT_REJECTED';
    if (!(res.ok && body.valid === true) && !sandbox) return { ok: false, reason };
    const signed = readToken(token);
    if (signed.nonce !== nonce) return { ok: false, reason: 'WRONG_NONCE' };
    if (signed.status !== 'SUCCESS') return { ok: false, reason: 'RESULT_NOT_SUCCESS' };
    return { ok: true, signed };
  }

  async function compare(selfie, idPhoto) {
    const res = await fetch(COMPARE_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${licenseKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ captured_b64: selfie, reference_b64: idPhoto, use_case: 'kyc_onboarding' }),
      signal: AbortSignal.timeout(30_000),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) return { error: body.detail?.error || body.error || `HTTP_${res.status}` };
    return body;
  }

  async function finish(input) {
    const session = sessions.get(input?.session_id);
    sessions.delete(input?.session_id);                       // one try for each session
    if (!session || now() - session.createdAt > SESSION_MS) return { decision: 'rejected', reason: 'SESSION_EXPIRED' };
    for (const field of ['scan_result', 'capture_result', 'id_photo', 'selfie']) {
      if (typeof input[field] !== 'string' || !input[field]) return { decision: 'rejected', reason: `MISSING_${field.toUpperCase()}` };
    }

    // 1. Was a document really scanned, for this session?
    const scan = await checkSigned(input.scan_result, 'scan', session.scanNonce);
    if (!scan.ok) return { decision: 'rejected', reason: `SCAN_${scan.reason}` };

    // 2. Was a live selfie really taken, for this session?
    const capture = await checkSigned(input.capture_result, 'capture', session.captureNonce);
    if (!capture.ok) return { decision: 'rejected', reason: `CAPTURE_${capture.reason}` };

    // 3. Are these the pictures that were signed? Otherwise an app could swap in someone else's.
    if (sha256(Buffer.from(input.id_photo, 'base64')) !== scan.signed.face_hash) return { decision: 'rejected', reason: 'ID_PHOTO_CHANGED' };
    const selfieIsSigned = sha256(Buffer.from(input.selfie, 'base64')) === capture.signed.face_hash;
    // iPhone gives the app a new JPEG of the selfie, so its hash differs from the signed one. See the README.
    if (!selfieIsSigned && capture.signed.platform !== 'ios') return { decision: 'rejected', reason: 'SELFIE_CHANGED' };

    if (scan.signed.is_expired) return { decision: 'rejected', reason: 'ID_EXPIRED' };

    // 4. Is the person in the selfie the person on the ID?
    const face = await compare(input.selfie, input.id_photo);
    if (face.error) return { decision: 'review', reason: `COMPARE_${face.error}` };
    if (face.recommendation === 'reject') return { decision: 'rejected', reason: 'FACE_NOT_MATCHED' };
    if (face.recommendation !== 'accept') return { decision: 'review', reason: 'FACE_NOT_SURE' };
    if (scan.signed.requires_review) return { decision: 'review', reason: 'ID_NEEDS_A_LOOK' };
    return { decision: 'approved', reason: 'OK' };             // now mark this user as verified in your database
  }

  return { start, finish };
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    const parts = []; let size = 0;
    req.on('data', (part) => { size += part.length; if (size > MAX_BODY) { reject(new Error('TOO_LARGE')); req.destroy(); } else parts.push(part); });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(parts).toString('utf8') || '{}')); } catch { reject(new Error('BAD_JSON')); } });
    req.on('error', reject);
  });
}

export function createServer(kyc) {
  return http.createServer(async (req, res) => {
    const reply = (status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
    try {
      // Put your own sign-in check here, before either route.
      if (req.method === 'POST' && req.url === '/kyc/start') return reply(200, kyc.start());
      if (req.method === 'POST' && req.url === '/kyc/finish') return reply(200, await kyc.finish(await readJson(req)));
      return reply(404, { error: 'NOT_FOUND' });
    } catch (err) {
      if (err.message === 'BAD_JSON' || err.message === 'TOO_LARGE') return reply(400, { error: err.message });
      console.error(err);                                      // never log the pictures or the results
      return reply(502, { decision: 'review', reason: 'CHECK_UNAVAILABLE' });
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const licenseKey = process.env.VERIS_LICENSE_KEY;
  if (!licenseKey) { console.error('Set VERIS_LICENSE_KEY in .env'); process.exit(1); }
  const port = Number(process.env.PORT || 3000);
  createServer(createKyc({ licenseKey })).listen(port, () => console.log(`KYC server on http://localhost:${port}`));
}
