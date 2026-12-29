import UIKit
import VerisCaptureSDK
import VerisScanSDK

/// Scan the ID, take a live selfie, then let your server decide: approved, review or rejected.
final class KycViewController: UIViewController {
    private static let start = "You need your ID and a well-lit place."
    private static let offline = "Something went wrong. Check your connection and try again."
    private static let unavailable = "The selfie check is not available right now."

    private let message = UILabel()
    private let button = UIButton(type: .system)

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        message.text = Self.start
        message.numberOfLines = 0
        message.textAlignment = .center
        button.setTitle("Verify me", for: .normal)
        button.titleLabel?.font = .preferredFont(forTextStyle: .headline)
        button.addTarget(self, action: #selector(startKyc), for: .touchUpInside)

        let stack = UIStackView(arrangedSubviews: [message, button])
        stack.axis = .vertical
        stack.spacing = 24
        stack.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.centerYAnchor.constraint(equalTo: view.centerYAnchor),
            stack.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 24),
            stack.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -24),
        ])
    }

    @objc private func startKyc() {
        button.isEnabled = false
        Task {
            do { scanId(try await KycServer.start()) } catch { stop(Self.offline) }
        }
    }

    // 1. Read the ID. The country list is yours to choose.
    private func scanId(_ session: KycServer.Session) {
        let countries = [ScanCountry("NG"), ScanCountry("ZA"), ScanCountry("KE"), ScanCountry("UG")]
        let config = ScanConfig(sessionNonce: session.scan_nonce, countries: countries)
        VerisScan.startGuidedScan(from: self, config: config) { [weak self] response in
            DispatchQueue.main.async {
                switch response {
                case .success(let id):
                    guard let photo = id.faceImageBase64, let signed = id.signedPayload else {
                        self?.stop("We could not read the photo on that ID. Please try again.")
                        return
                    }
                    self?.takeSelfie(session, idPhoto: photo, scanResult: signed)
                case .failure(let failure):
                    self?.stop(failure.reason == .cancelled ? Self.start : failure.userMessage)
                }
            }
        }
    }

    // 2. Take a live selfie.
    private func takeSelfie(_ session: KycServer.Session, idPhoto: String, scanResult: String) {
        let config = VerisConfig(licenseKey: Settings.licenseKey, initNonce: session.init_nonce)
        VerisCapture.initialise(config: config) { [weak self] ready in
            DispatchQueue.main.async {
                guard let self else { return }
                switch ready {
                case .ready, .gracePeriod: break
                default: return self.stop(Self.unavailable)
                }
                VerisCapture.startVerification(from: self, session: VerisSessionConfig(nonce: session.capture_nonce)) { [weak self] result in
                    DispatchQueue.main.async {
                        switch result {
                        case .success(let selfie):
                            guard let jpeg = selfie.faceImage.jpegData(compressionQuality: 0.95) else {
                                self?.stop("Please take the selfie again.")
                                return
                            }
                            self?.finish(KycServer.Proof(
                                session_id: session.session_id, scan_result: scanResult, id_photo: idPhoto,
                                capture_result: selfie.signedResult, selfie: jpeg.base64EncodedString()
                            ))
                        case .failure(_, let reason, _): self?.stop(reason)
                        case .cancelled: self?.stop(Self.start)
                        default: self?.stop(Self.unavailable)
                        }
                    }
                }
            }
        }
    }

    // 3. Your server checks both results and matches the two faces.
    private func finish(_ proof: KycServer.Proof) {
        Task {
            do {
                switch try await KycServer.finish(proof).decision {
                case "approved": stop("You are verified.")
                case "review": stop("Thank you. We will look at this and get back to you.")
                default: stop("We could not verify you. Please try again.")
                }
            } catch { stop(Self.offline) }
        }
    }

    private func stop(_ text: String) {
        message.text = text
        button.isEnabled = true
    }
}
