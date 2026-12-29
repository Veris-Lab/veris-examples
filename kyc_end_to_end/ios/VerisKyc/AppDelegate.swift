import UIKit
import VerisScanSDK

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    var window: UIWindow?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        VerisScan.initialize(licenseKey: Settings.licenseKey)
        window = UIWindow(frame: UIScreen.main.bounds)
        window?.rootViewController = KycViewController()
        window?.makeKeyAndVisible()
        return true
    }
}
