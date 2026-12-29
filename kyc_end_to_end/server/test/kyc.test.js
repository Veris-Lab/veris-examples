import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import { createKyc } from '../server.js';

const b64 = (s) => Buffer.from(s).toString('base64');
const hash = (s) => crypto.createHash('sha256').update(s).digest('hex');
const token = (p) => `x.${Buffer.from(JSON.stringify(p)).toString('base64url')}.y`;

function setup({ key = 'veris_live_x', verify = () => [200, { valid: true }], face = { recommendation: 'accept' }, faceStatus = 200, now } = {}) {
  const calls = [];
  const fetch = async (url, options) => {
    const body = JSON.parse(options.body); calls.push({ url, body });
    const [status, out] = url.includes('verify-result') ? verify(body) : [faceStatus, face];
    return new Response(JSON.stringify(out), { status });
  };
  const kyc = createKyc({ licenseKey: key, fetch, now }); const s = kyc.start();
  const send = (scan = {}, capture = {}, extra = {}) => kyc.finish({
    session_id: s.session_id, id_photo: b64('id'), selfie: b64('me'),
    scan_result: token({ status: 'SUCCESS', nonce: s.scan_nonce, face_hash: hash('id'), ...scan }),
    capture_result: token({ status: 'SUCCESS', nonce: s.capture_nonce, face_hash: hash('me'), platform: 'android', ...capture }), ...extra,
  });
  return { send, calls };
}
const rejected = (reason) => ({ decision: 'rejected', reason });

test('a genuine ID, a live selfie and a match are approved', async () => {
  const { send, calls } = setup();
  assert.deepEqual(await send(), { decision: 'approved', reason: 'OK' });
  assert.deepEqual(calls.map((c) => c.body.product), ['scan', 'capture', undefined]);
});
test('a session works once', async () => { const { send } = setup(); await send(); assert.deepEqual(await send(), rejected('SESSION_EXPIRED')); });
test('an old session is refused', async () => { let t = 0; const { send } = setup({ now: () => t }); t = 11 * 60_000; assert.deepEqual(await send(), rejected('SESSION_EXPIRED')); });
test('a result made for another session is refused', async () => assert.deepEqual(await setup().send({}, { nonce: 'other' }), rejected('CAPTURE_WRONG_NONCE')));
test('swapped pictures are refused', async () => {
  assert.deepEqual(await setup().send({}, {}, { id_photo: b64('z') }), rejected('ID_PHOTO_CHANGED'));
  assert.deepEqual(await setup().send({}, {}, { selfie: b64('z') }), rejected('SELFIE_CHANGED'));
});
test('a forged result is refused', async () => assert.deepEqual(await setup({ verify: () => [422, { valid: false, reason: 'SIGNATURE_INVALID' }] }).send(), rejected('SCAN_SIGNATURE_INVALID')));
test('sandbox results pass only with a sandbox key', async () => {
  const verify = () => [422, { valid: false, reason: 'SANDBOX_RESULT_REJECTED' }];
  assert.equal((await setup({ key: 'veris_sandbox_x', verify }).send()).decision, 'approved');
  assert.deepEqual(await setup({ verify }).send(), rejected('SCAN_SANDBOX_RESULT_REJECTED'));
});
test('faces: no match is refused, not sure and errors go to a person', async () => {
  assert.deepEqual(await setup({ face: { recommendation: 'reject' } }).send(), rejected('FACE_NOT_MATCHED'));
  assert.equal((await setup({ face: { recommendation: 'manual_review' } }).send()).decision, 'review');
  assert.equal((await setup({ faceStatus: 422, face: { detail: { error: 'FACE_NOT_DETECTED' } } }).send()).reason, 'COMPARE_FACE_NOT_DETECTED');
});
test('an expired ID is refused and an unclear one goes to a person', async () => {
  assert.deepEqual(await setup().send({ is_expired: true }), rejected('ID_EXPIRED'));
  assert.equal((await setup().send({ requires_review: true })).decision, 'review');
});
