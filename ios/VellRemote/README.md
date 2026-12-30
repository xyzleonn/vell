# Vell Remote (iOS)

Lightweight native SwiftUI `WKWebView` wrapper for Vell Remote.

## Why native?
- Removes the iOS Safari keyboard accessory bar (`^ v ✓`) completely.
- Full-bleed dark launch screen and borderless Vell app icon.
- Persists login cookies across app launches and opens external links in Safari.

## Install on your iPhone
1. Open `ios/VellRemote/VellRemote.xcodeproj` in Xcode:
   ```sh
   open ios/VellRemote/VellRemote.xcodeproj
   ```
2. Select the **VellRemote** target → **Signing & Capabilities** → choose your Apple ID under **Team** (change Bundle Identifier if Xcode asks).
3. Connect your iPhone, select it as the run destination, and press **Run (`⌘R`)**.
4. Enter your private Tailscale HTTPS URL (e.g. `https://your-mac.tailnet.ts.net`) and sign in with your Vell remote password.
