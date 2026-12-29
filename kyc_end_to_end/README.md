# Check an ID, a selfie, and that they match

One small server and four small apps (Android, iOS, Flutter, React Native) that do the same thing:

1. The app asks your server for one-time codes (nonces).
2. **Veris Scan** reads the ID on the phone and cuts out the photo on it.
3. **Veris Capture** takes a live selfie.
4. The app sends both signed results to your server.
5. Your server checks the results, compares the two faces, and answers `approved`, `review` or `rejected`.

The phone never decides. Anyone can change an app on their own phone, so the answer is made on the server.

> The server has automated tests. The apps build, but this version has not yet been run from start to finish on real phones. If something does not work for you, please [open an issue](https://github.com/Veris-Lab/veris-examples/issues).

## 1. Start the server

You need Node.js 20.6 or later and a sandbox key from the [dashboard](https://dashboard.verisinfra.com).

```bash
cd server
cp .env.example .env     # put your sandbox key in it
npm start                # http://localhost:3000
npm test                 # optional
```

## 2. Run one of the apps

Use a real phone: the camera checks need one.

**Android phones:** run `adb reverse tcp:3000 tcp:3000` once with the phone plugged in, so `http://localhost:3000` on the phone reaches your computer.
**iPhone:** use your computer's address on the Wi-Fi instead, for example `http://192.168.1.20:3000`.

| App | Where the key and address go | Run it |
|---|---|---|
| [android](android/) | `VERIS_KEY` and `KYC_SERVER` in `gradle.properties` | Open in Android Studio, or `./gradlew installDebug` |
| [ios](ios/) | `VerisKyc/Settings.swift` | Open `VerisKyc.xcodeproj`, choose your team, run |
| [flutter](flutter/) | on the command line | `flutter run --dart-define=VERIS_KEY=veris_sandbox_... --dart-define=SERVER=http://localhost:3000` |
| [react-native](react-native/) | `config.ts` | `npm install`, then `npm run android`, or `cd ios && pod install` and `npm run ios` |

## Good to know

- **Sandbox:** a sandbox key has 10 Compare API calls in total. Veris refuses sandbox results on purpose (`SANDBOX_RESULT_REJECTED`) after checking the signature. This server treats that as "wired up correctly" only when its own key is a sandbox key.
- **Real-person check:** passive liveness starts on the Launch plan. On Spark and Build the selfie is taken without it. See [pricing](https://verisinfra.com/pricing).
- **iPhone selfie:** the iOS SDK hands your app a new JPEG of the selfie, so its hash differs from the signed one. The server cannot tie that picture to the signed result, so treat the iPhone selfie match with that in mind.
- **Going live:** put the routes behind your own sign-in, keep sessions in your database, use `https`, and remove the plain `http` allowance from the app.
- **What to keep:** decide with your own privacy rules. This example saves no pictures.

More: [verify results on your server](https://docs.verisinfra.com/verify) · [Scan](https://docs.verisinfra.com/scan) · [Capture](https://docs.verisinfra.com/capture) · [Compare API](https://docs.verisinfra.com/compare)
