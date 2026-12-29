import 'dart:convert';

import 'package:http/http.dart' as http;
import 'package:veris_capture/veris_sdk.dart';
import 'package:veris_capture/veris_types.dart';
import 'package:veris_scan/veris_scan.dart';

/// flutter run --dart-define=VERIS_KEY=veris_sandbox_... --dart-define=SERVER=http://localhost:3000
const licenseKey = String.fromEnvironment('VERIS_KEY');
const server = String.fromEnvironment('SERVER', defaultValue: 'http://localhost:3000');

/// Stops the flow with something the person can read. An empty message means they closed the camera.
class KycStopped implements Exception {
  const KycStopped(this.message);
  final String message;
}

/// Scan the ID, take a live selfie, then let your server decide: approved, review or rejected.
Future<String> runKyc() async {
  final session = await _post('/kyc/start', const {});

  // 1. Read the ID. The country list is yours to choose.
  await VerisScan.instance.init(licenseKey: licenseKey);
  final scan = await VerisScan.instance.startGuidedScan(
    config: ScanConfig(
      countries: const [ScanCountry('NG'), ScanCountry('ZA'), ScanCountry('KE'), ScanCountry('UG')],
      sessionNonce: session['scan_nonce'] as String,
    ),
  );
  final ScanResult id;
  switch (scan) {
    case ScanResult r:
      id = r;
    case ScanFailure f:
      throw KycStopped(f.reason == ScanFailureReason.cancelled ? '' : f.userMessage);
  }
  if (id.faceImageBase64 == null || id.signedPayload == null) {
    throw const KycStopped('We could not read the photo on that ID. Please try again.');
  }

  // 2. Take a live selfie.
  final ready = await VerisCapture.instance.initialise(
    config: VerisConfig(licenseKey: licenseKey, initNonce: session['init_nonce'] as String),
  );
  if (ready is! VerisInitReady && ready is! VerisInitGracePeriod) {
    throw const KycStopped('The selfie check is not available right now.');
  }
  final capture = await VerisCapture.instance.startVerification(
    session: VerisSessionConfig(nonce: session['capture_nonce'] as String),
  );
  final VerisSuccess selfie;
  switch (capture) {
    case VerisSuccess s:
      selfie = s;
    case VerisFailure f:
      throw KycStopped(f.humanReadableReason);
    case VerisCancelled _:
      throw const KycStopped('');
    case VerisSubscriptionInactive _:
      throw const KycStopped('The selfie check is not available right now.');
    case VerisError e:
      throw KycStopped(e.message);
  }
  if (selfie.faceImageBase64 == null) throw const KycStopped('Please take the selfie again.');

  // 3. Your server checks both results and matches the two faces.
  final answer = await _post('/kyc/finish', {
    'session_id': session['session_id'],
    'scan_result': id.signedPayload,
    'id_photo': id.faceImageBase64,
    'capture_result': selfie.signedResult,
    'selfie': selfie.faceImageBase64,
  });
  return answer['decision'] as String;
}

Future<Map<String, dynamic>> _post(String path, Map<String, dynamic> body) async {
  final res = await http
      .post(Uri.parse('$server$path'), headers: {'Content-Type': 'application/json'}, body: jsonEncode(body))
      .timeout(const Duration(seconds: 60));
  if (res.statusCode != 200) throw const KycStopped('We could not reach the server. Please try again.');
  return jsonDecode(res.body) as Map<String, dynamic>;
}
