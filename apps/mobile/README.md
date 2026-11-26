# QCut mobile: bare React Native

One app with two roles, fixed per phone number: **customer** and **salon owner** (barbershop, beauty parlour or
unisex salon). React Native **0.88.1** (New Architecture, Hermes), React Native CLI, **no Expo**. App id
`com.qcut.app`, display name "QCut". The architecture mirrors the owner's earlier bare RN reference app (React Navigation, TanStack Query,
Keychain token storage, Socket.IO, Firebase messaging, react-native-localize).

The contract is `docs/API.md`; behaviour comes from `docs/PRD.md` (v0.4) and `docs/DECISIONS.md`. Queue rules live in
`@qcut/shared` and on the server. The app renders the server's views (`customerEntryView`, `ownerBoardView`,
`publicQueueSummary`) and never re-implements queue rules.

## Prerequisites

| | |
|---|---|
| Node | ≥ 22.11 (npm workspaces, one root `node_modules`) |
| Android | JDK 17, Android SDK Platform 36/37, Build-Tools 37, NDK 27.1.12297006, CMake 3.31.6 on Windows |
| iOS (macOS only) | Xcode 16+, CocoaPods (`bundle install` uses the Gemfile), iOS 15.5+ |

**Windows: use CMake 3.31.6 or newer** (the default 3.22.1 ninja fails on paths over 260 characters). Point Gradle at
it in `android/local.properties` (machine-specific, git-ignored; use forward slashes):

```properties
sdk.dir=C:/Users/<you>/AppData/Local/Android/Sdk
cmake.dir=C:/Users/<you>/AppData/Local/Android/Sdk/cmake/3.31.6
```

## 1. Install and build shared code (repo root)

```bash
npm install
npm run build:shared        # @qcut/shared → packages/shared/dist (Metro resolves it from there)
npm run dev:api             # API on http://localhost:4100
```

## 2. API URL

Debug builds use the API on the computer that serves the JS bundle. There's nothing to edit:

| Device | Bundle loaded from | API used |
|---|---|---|
| Android emulator | `10.0.2.2:8098` | `http://10.0.2.2:4100` |
| USB phone | `localhost:8098` via `adb reverse` | `http://localhost:4100` via `adb reverse` |
| Phone on the same Wi-Fi | `<PC LAN IP>:8098` | `http://<PC LAN IP>:4100` |

```bash
adb reverse tcp:8098 tcp:8098   # Metro
adb reverse tcp:4100 tcp:4100   # API
```

Release builds have no dev server: set `API_URL_OVERRIDE` in `src/env.ts`. The same file holds the support contacts
(owner to supply before launch, PRD OS-3) and the consent version.

## 3. Run

Metro uses port **8098** (8081 and 8088 belong to other local projects; don't stop them).

```bash
cd apps/mobile
npm run start                      # react-native start --port 8098
npm run android                    # react-native run-android --port 8098
# iOS (macOS)
cd ios && bundle install && bundle exec pod install && cd .. && npm run ios
```

`android/gradle.properties` sets `reactNativeDevServerPort=8098` and the Podfile / `.xcode.env` set
`RCT_METRO_PORT=8098`. Only ARM ABIs are built by default; for an x86_64 emulator add
`-PreactNativeArchitectures=x86_64`.

## 4. Google Maps key (owner supplies it; never commit it)

Maps are optional. **Without a key the app builds and runs**: Explore shows the list with a notice instead of the
map, and the salon page shows Directions (a link-out) without the mini-map. Native code passes a
`mapsKeyConfigured` launch prop to JS, so a MapView is never mounted without a key.

Create the keys in the India-billed GCP project (PRD §11.3): one **Android** key restricted to package
`com.qcut.app` + your signing SHA-1 and to "Maps SDK for Android", one **iOS** key restricted to bundle
`com.qcut.app` and to "Maps SDK for iOS". No Places, Geocoding, Routes or Distance Matrix APIs are used (MAP-01/02).

**Android**, first match wins:

1. `android/local.properties` (git-ignored): `QCUT_MAPS_API_KEY=AIza...`
2. a user-level Gradle property in `~/.gradle/gradle.properties`, or `-PQCUT_MAPS_API_KEY=...`
3. the environment: `QCUT_MAPS_API_KEY` or `GOOGLE_MAPS_ANDROID_KEY` (CI secrets)

`android/app/build.gradle` injects it into the `com.google.android.geo.API_KEY` manifest placeholder and sets
`BuildConfig.MAPS_KEY_SET`.

**iOS**: copy `ios/QCut/Config/Maps.local.xcconfig.example` to `ios/QCut/Config/Maps.local.xcconfig` (git-ignored)
and set `QCUT_MAPS_API_KEY = AIza...`. The tracked `QCut.xcconfig` includes it optionally; `Info.plist` exposes it as
`QCutMapsApiKey`; `AppDelegate.swift` calls `GMSServices.provideAPIKey` only when it's set. The Podfile adds
`react-native-maps/Google`.

## 5. Firebase (push) is optional

Without the config files the app builds and runs, logs `push disabled`, and relies on sockets plus 15 s polling;
customers tick "I'll keep QCut open" to join.

1. In the Firebase console add an Android app `com.qcut.app` and an iOS app `com.qcut.app`.
2. Put `google-services.json` in `android/app/`. The Gradle plugin is applied only when that file exists.
3. Put `GoogleService-Info.plist` in `ios/QCut/` and add it to the Xcode target. `FirebaseApp.configure()` runs only
   when the file is in the bundle. For iOS also upload an APNs key in Firebase.
4. API side: set `PUSH_PROVIDER` and `FCM_SERVICE_ACCOUNT_JSON` in `apps/api/.env`.

Both files are git-ignored and come from CI secrets.

Android notification channels (docs/API.md §9.1) are created natively in `MainApplication.kt`: `qcut_turn` (high
importance: YOUR_TURN, NEAR, CHAIR_CHANGED, CALL_WITHDRAWN, UNDO_CORRECTION, BACK_IN_LINE_RESTORED, BREAK_ENDED, NUDGE)
and `qcut_default`, which `firebase.json` also makes the FCM fallback channel. Names are localised (en/bn/hi).

Push handling (`src/lib/push.ts`): owners register at sign-in (presence pings need it); customers are asked at their
first join. Data-only `{ type: 'PRESENCE_PING', pingId }` messages are acknowledged over HTTPS from the headless
handler in `index.js`, even when the app is killed (BR-16). Taps open the matching screen and send
`/notifications/ack`; the turn alert is also acknowledged by entry (`POST /me/entries/:id/ack-turn`) whenever the
app is in the foreground showing the called state.

## 6. Brand, fonts, icons

- Logo art is transparent and drawn from geometry (`brand/qmark.py` + OFL Nunito). `python brand/gen_logo.py` (from
  `apps/mobile`) writes `src/assets/qmark-clear*` (light surfaces), `qmark-dark*` (centred, lifted on-navy gradient),
  `wordmark*` (light) and `wordmark-dark*` (navy, white "Cut"), plus the native splash mark: Android
  `drawable/ic_splash_logo.xml` (vector, inside the Android 12 160 dp circle) and the iOS `LaunchLogo` images. The
  splash mark is ~113 dp tall on every layer (Android 12 SplashScreen and window background, iOS LaunchScreen, JS
  `BrandSplash`), so the hand-off doesn't jump. `python brand/gen_icons.py <apps/mobile>` still makes the launcher
  icons and the iOS AppIcon (mark on white). The old `qcut-logo.png` (grey box) is no longer used.
- UI kit: tokens in `src/lib/theme.ts` (spacing `S`, type scale `TYPE`, layered `SHADOW` with an elevation fallback
  below Android 9, `GRADIENT` strings for Fabric `backgroundImage`); components in `src/components/ui.tsx`
  (`Segmented`, `Skeleton` / `Loading`, `PulseDots`, `IconBubble`, `HeaderBar`, `useReducedMotion`). Gradients and
  shadows are Fabric style props, so there is no extra native dependency.
- Fonts: Noto Sans Bengali and Noto Sans Devanagari (OFL, `assets/fonts/OFL.txt`), Regular and Bold, instanced from
  the variable fonts and subset to their script plus basic Latin (about 580 KB total). Android gets them through
  `sourceSets.main.assets` (`../../assets`); iOS lists them in `Info.plist` `UIAppFonts` and the Xcode Resources
  phase. Bengali text uses a 1.45 line height.

## 7. Verify without native toolchains

```bash
npm run typecheck -w @qcut/mobile
npx react-native bundle --platform android --dev false --entry-file index.js --bundle-output build/index.android.bundle --assets-dest build/android-assets
```

## Layout

- `index.js` → `src/App.tsx` (providers, NavigationContainer, push and deep links, `user:<id>` room)
- `src/navigation`: auth-gated root stack, customer tabs (Explore · My queue · History · Account) and owner tabs
  (Queue · Salon · Feedback · More)
- `src/screens`: `auth/` onboarding, `c/` customer, `o/` owner (`o/queue.tsx` is the queue console), `common/`
- `src/lib`: API client (Keychain tokens, refresh rotation, Idempotency-Key), auth, i18n (shared bundles + app
  strings in bn/en/hi), sockets, push, owner presence and PIN token, location, maps flag, board and commands
- `src/components`: UI kit, salon cards, map, toast, "Your turn" alert
- Deep links: `qcut://salon/<id>`, `qcut://c/queue`, `qcut://rate/<entryId>`, `qcut://o/queue`
