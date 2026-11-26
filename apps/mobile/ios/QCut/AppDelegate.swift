import FirebaseCore
import GoogleMaps
import UIKit

@main
class AppDelegate: UIResponder, UIApplicationDelegate {
  func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    // Push via FCM is optional. Add ios/QCut/GoogleService-Info.plist (Firebase console, bundle com.qcut.app) to
    // enable it; without the file Firebase is skipped and the app logs "push disabled".
    if Bundle.main.path(forResource: "GoogleService-Info", ofType: "plist") != nil {
      FirebaseApp.configure()
    }
    // Google Maps key from the untracked ios/QCut/Config/Maps.local.xcconfig (see QCut.xcconfig).
    if let key = AppDelegate.mapsApiKey {
      GMSServices.provideAPIKey(key)
    }
    return true
  }

  /// The Maps key injected through Info.plist, or nil when none was configured at build time.
  static var mapsApiKey: String? {
    guard let raw = Bundle.main.object(forInfoDictionaryKey: "QCutMapsApiKey") as? String else { return nil }
    let key = raw.trimmingCharacters(in: .whitespaces)
    return key.isEmpty || key.hasPrefix("$(") ? nil : key
  }
}
