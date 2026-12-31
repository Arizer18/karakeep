# iPhone share sheet setup

This page covers saving links from an iPhone into your own Vaulter server with
the share sheet. Vaulter is a fork of Karakeep and works with its apps. You can
use the official Karakeep iOS app, or build the app from this repository
yourself.

## Use the official app

The [Karakeep iOS app](https://apps.apple.com/us/app/karakeep-app/id6479258022)
works with any Karakeep server, including Vaulter. Its share extension is the
code in `apps/mobile`, built with
[expo-share-intent](https://github.com/achorein/expo-share-intent).

### Server address

1. Find the address the phone can reach, for example
   `http://192.168.1.20:3000` on your home Wi-Fi, or your HTTPS domain if the
   server sits behind a reverse proxy.
2. In the app, tap **Server:** under the sign-in button and enter the address,
   including `http://` or `https://`. The app rejects an address without a
   scheme. If a proxy in front of the server needs extra headers, add them
   under **Custom Headers (Advanced)** on the same screen.

**HTTP vs HTTPS.** iOS App Transport Security (ATS) blocks plain HTTP for apps
by default. Since iOS 17 it also blocks connections to raw IP addresses by
default
([NSAllowsLocalNetworking](https://developer.apple.com/documentation/bundleresources/information-property-list/nsapptransportsecurity/nsallowslocalnetworking)).
The app's config (`apps/mobile/app.config.js`) sets `NSAllowsArbitraryLoads`
and no other global ATS key, so ATS doesn't apply to it
([NSAppTransportSecurity, Versioning](https://developer.apple.com/documentation/bundleresources/information-property-list/nsapptransportsecurity)).
This means `http://192.168.x.x:3000` works. Use HTTPS when you reach the server
from outside your home network, because the API key is sent with every
request.

**Local Network permission.** Since iOS 14, the first time an app connects to
an address on your Wi-Fi or Ethernet network, iOS asks whether to allow access
to devices on your local network
([TN3179](https://developer.apple.com/documentation/technotes/tn3179-understanding-local-network-privacy)).
Tap **Allow**. If you denied it, turn it back on in **Settings > Privacy &
Security > Local Network**. Some details from that note:

- The first request can fail before you answer the prompt. Try again after
  allowing.
- App extensions share the app's permission.
- Traffic over cellular or a VPN (for example Tailscale) doesn't count as local
  network traffic, so a server reached through a VPN address doesn't need this
  permission.

### Sign in

Sign in with your email and password, or paste an API key created in the web
app under **Settings > API Keys**. With a password, the app exchanges it once
for an API key (`apiKeys.exchange`) and keeps only the key. The password isn't
stored.

The server address, API key and app settings are stored with
[expo-secure-store](https://docs.expo.dev/versions/latest/sdk/securestore/),
which uses the iOS Keychain. The share extension doesn't read them. It only
passes the shared item to the app.

## Share from other apps

Open the share sheet in any app and choose **Karakeep**. If it isn't in the
row of apps, tap **More** at the end of the row and add it. The extension accepts
web URLs, text, one image, and up to 10 files (images and PDFs).

The share extension doesn't save anything itself. It writes the shared item to
an App Group container and opens the Karakeep app, which saves it
([expo-share-intent](https://github.com/achorein/expo-share-intent#readme)).
The app then shows the result and returns to its home screen after a few
seconds.

| Shared item | Saved as |
| --- | --- |
| A web URL (Safari, and the share buttons of Instagram, YouTube, Reddit, X and Pinterest) | Link |
| Text that contains a URL, such as "Check this out https://…" | Link to the URL found in the text |
| Text without a URL | Note (text bookmark) |
| An image or a PDF (Photos, Files) | Asset bookmark |

Apps decide whether they share a URL or text with a URL in it, and this can
change between app versions. Both are saved as links: expo-share-intent
extracts the URL from shared text as `webUrl`. Links shared from social apps
often carry tracking params (`?igsh=`, `?si=`, `?share_id=`, `?s=&t=`,
`?utm_*`). The server ignores them when it looks for duplicates (see below).

Every save goes to your main library. Choosing a list or a canvas while sharing
isn't supported yet.

### Duplicates

Saving a link you already have shows **"Hoarded again!"** and **Manage**
opens the existing bookmark. The server moves it back to the top of your
library and unarchives it, without creating a second bookmark.

The server treats these as the same link for the same user, so a link imported
earlier (for example from an Instagram export) and a later share of it match:

- **Instagram:** the post or reel shortcode, across `/p/`, `/reel/`, `/reels/`,
  `/tv/`, with or without a username in the path, on `www.`, `m.` or the bare
  host. Tracking params are ignored.
- **YouTube:** the video id, across `watch?v=`, `youtu.be/`, `/shorts/`,
  `/live/`, on `www.`, `m.`, `music.` or the bare host. All query params are
  ignored, including `list`, `t` and `si`, because the bookmark is the video.
  Playlist pages (`/playlist?list=`) and channels are compared as ordinary
  URLs.
- **Reddit:** the post id, across `www.`, `old.`, `new.`, `m.` and the bare
  host, `redd.it/ID` and `/comments/ID` with or without the subreddit or slug.
  Query params like `share_id`, `context` and `utm_*` are ignored. Comment
  permalinks are compared as ordinary URLs.
- **X/Twitter:** the status id, across `x.com`, `twitter.com`, `mobile.` and
  `www.` hosts and any username. Query params like `s`, `t` and `ref_src` are
  ignored.
- **Pinterest:** the pin id on `pinterest.<tld>/pin/ID/`, ignoring query
  params like `utm_*`, `invite_code` and `sender`.
- **Other sites:** compared as before. Case in the scheme and host, default
  ports, a trailing slash and plain `#fragments` are ignored. Query params,
  including tracking params, still count.

Limits:

- Short links that redirect (`pin.it/…`, Reddit `/r/sub/s/…` share links) can
  only be resolved with a network request, so they aren't matched with the
  full URL.
- A saved URL is only found through shapes the server looks up. These aren't
  looked up: a different username in an Instagram or X path, a Reddit post
  saved under a subreddit when the new link has none, YouTube links with params
  before `v=`, and regional Pinterest hosts other than the one shared.
- Bookmarks keep the URL exactly as shared. The canonical form is only used for
  matching.

### Failures and offline saves

- **Server unreachable or phone offline:** links and notes are queued on the
  phone and the app shows **"Saved offline"**. The app sends the queue oldest
  first when the server answers again, retries every minute while items are
  left, and shows a toast with the number saved. Queued items are listed in the
  app's pending screen. Images and files aren't queued.
- **The server rejects the item** (for example an invalid URL): the app shows
  **"Oops!"** with the server's message for about three seconds. The item isn't
  queued, so share it again after fixing the cause.
- **Still saving after five seconds:** the app shows **"Still saving..."** and
  a **Dismiss** button.

## Build the app yourself

Build your own copy only if you need changes in `apps/mobile`. Otherwise the
official app works with this server.

Requirements:

- A Mac with full Xcode, not just the Command Line Tools. expo-share-intent
  needs native code, so it can't run in Expo Go. Use a development build
  ([expo-share-intent: Expo Go](https://github.com/achorein/expo-share-intent#expo-go-)).
- Your own bundle identifier. `app.hoarder.hoardermobile` belongs to the
  official app. Change `ios.bundleIdentifier` in `apps/mobile/app.config.js`.
  The plugin derives the App Group id from it (`group.<bundle id>`) unless you
  set `iosAppGroupIdentifier`. The app and the share extension each need their
  own App ID and the App Groups capability.

Build and run on a connected iPhone
([Expo: local app development](https://docs.expo.dev/guides/local-app-development/)):

```sh
cd apps/mobile
pnpm clean:prebuild           # generates ios/ with the share extension target
pnpm ios --device             # development build, needs the Expo dev server
pnpm ios:release --device     # standalone release build
```

In Xcode, choose your team under **Signing & Capabilities** for both the app
target and the share extension target. On the phone, turn on **Developer Mode**
in **Settings > Privacy & Security**
([Enabling Developer Mode](https://developer.apple.com/documentation/xcode/enabling-developer-mode-on-a-device)).

### Free Apple account (Personal Team)

App Groups are available without a paid membership
([Supported capabilities (iOS)](https://developer.apple.com/help/account/reference/supported-capabilities-ios/)),
so the share extension works with a free account. Apple sets these limits
([About your developer account](https://developer.apple.com/help/account/basics/about-your-developer-account/)):

- Provisioning profiles expire 7 days after they're issued. Rebuild and
  reinstall the app from Xcode each week.
- Up to 10 App IDs, each expiring after 7 days. This app uses two: the app and
  the share extension.
- Up to 3 devices and 3 apps per device.

EAS internal (ad hoc) distribution needs a paid Apple Developer Program
membership
([Expo: internal distribution](https://docs.expo.dev/build/internal-distribution/)).
