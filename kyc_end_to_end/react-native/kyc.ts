import VerisCapture from '@verisinfra/react-native-capture';
import VerisScan from '@verisinfra/react-native-scan';
import { LICENSE_KEY, SERVER } from './config';

/** Stops the flow with something the person can read. An empty message means they closed the camera. */
export class KycStopped extends Error {}

export type Decision = 'approved' | 'review' | 'rejected';

/** Scan the ID, take a live selfie, then let your server decide. */
export async function runKyc(): Promise<Decision> {
  const session = await post('/kyc/start', {});

  // 1. Read the ID. The country list is yours to choose.
  await VerisScan.init({ licenseKey: LICENSE_KEY });
  const id = await VerisScan.startGuidedScan({
    config: {
      countries: [{ code: 'NG' }, { code: 'ZA' }, { code: 'KE' }, { code: 'UG' }],
      sessionNonce: session.scan_nonce,
    },
  });
  if (!id.success) throw new KycStopped(id.reason === 'CANCELLED' ? '' : id.userMessage);
  if (!id.faceImageBase64 || !id.signedPayload) {
    throw new KycStopped('We could not read the photo on that ID. Please try again.');
  }

  // 2. Take a live selfie.
  const ready = await VerisCapture.initialise({
    licenseKey: LICENSE_KEY,
    initNonce: session.init_nonce,
    environment: LICENSE_KEY.startsWith('veris_sandbox_') ? 'sandbox' : 'production',
  });
  if (ready.status !== 'ready' && ready.status !== 'gracePeriod') {
    throw new KycStopped('The selfie check is not available right now.');
  }
  const selfie = await VerisCapture.startVerification({ nonce: session.capture_nonce });
  if (selfie.type === 'cancelled') throw new KycStopped('');
  if (selfie.type === 'failure') throw new KycStopped(selfie.reason);
  if (selfie.type !== 'success') throw new KycStopped(selfie.message);
  if (!selfie.faceImageBase64) throw new KycStopped('Please take the selfie again.');

  // 3. Your server checks both results and matches the two faces.
  const answer = await post('/kyc/finish', {
    session_id: session.session_id,
    scan_result: id.signedPayload,
    id_photo: id.faceImageBase64,
    capture_result: selfie.signedResult,
    selfie: selfie.faceImageBase64,
  });
  return answer.decision as Decision;
}

async function post(path: string, body: object): Promise<Record<string, string>> {
  const res = await fetch(`${SERVER}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new KycStopped('We could not reach the server. Please try again.');
  return (await res.json()) as Record<string, string>;
}
