# Roadmap

What is planned after version 1.2.2 and not started yet. The goal is an AirDrop-like tool that works between any devices: the site for "nothing to install", apps for speed, background work and transfers without a shared network.

## 1. First-visit experience on the site

A person who opens the site for the first time is led through short steps, one at a time, instead of landing on the working screen. Every step can be skipped and none is shown again once answered.

**On a Mac**

1. Offer the Mac app: what it gives (full network speed, Share menu, notifications) and the install line with a copy button.
2. Show how sending through **Share** works with a short animation that plays the action: right-click a file, Share, Perekin, the device.
3. If the person declines the app: explain browser notifications and why they are useful (the Mac app or another device can call this one while the site is closed), with a **Turn on notifications** button at the bottom.

**On a phone**

1. Offer the app for the phone with the reason to install it: it can connect over Wi-Fi without a shared network.
2. A **Continue on the site** button at the bottom.

**On other computers**: the same shape as on a Mac once a desktop app exists for them; until then only the notifications step.

The Mac steps need nothing that does not exist yet and can be built first. The phone step depends on the phone apps (section 3).

## 2. Desktop app on Electron

One app for macOS, Windows and Linux built around the current Node server.

- Devices find each other on the local network by themselves (mDNS), without the site and without internet.
- Files go straight between apps over the local network at full speed; receiving works in the background.
- System pieces stay native per platform: the Share menu extension on macOS, the "Send to" or share target on Windows.
- The site stays as the option that needs no install and keeps working with the apps.

Cost: the download grows from about 1 MB to about 100 MB.

## 3. Phone apps on React Native

- **Android** comes first: it is the side that can create a temporary Wi-Fi network, so most connections without a shared network depend on it. It can receive in the background as a foreground service.
- **iPhone** second: it can join a network the Android app created (iOS asks for confirmation once). It cannot listen in the background, so receiving needs the app open or a notification that brings the person in. Publishing needs a paid Apple developer account and App Store review.

## 4. Transfers without a shared network

| Pair | How they connect |
| --- | --- |
| Android ↔ iPhone | Android creates a temporary network, the iPhone joins it |
| Android ↔ Android | the same, or Wi-Fi Direct |
| Android ↔ Mac or PC | Android creates the network, the computer joins it |
| iPhone ↔ Windows PC | Windows creates the network, the iPhone joins it |

Not planned: Mac ↔ Mac, Mac ↔ iPhone and iPhone ↔ iPhone, which AirDrop already covers.

A device with only a browser can still take part: the Android app shows a Wi-Fi QR code, the phone camera joins the network, and the browser opens a page served by the app. A browser cannot join a Wi-Fi network by itself.

## 5. Notifications between any devices

Today only the Mac app can notify a device, because sending a push message needs a secret key and a request that a web page is not allowed to make. For a phone to call a PC browser, or any site-to-site pair, the project needs a small relay server of its own (for example a Cloudflare Worker): it keeps the sender key and forwards an already encrypted message to the browser's push service. The card on the site then stops being about "the Mac" and offers notifications from any device.

Needs a free hosting account created by the project owner.

## Order

1. First-visit steps for the Mac on the site.
2. Shared protocol for finding devices and sending files without the site.
3. Electron desktop app.
4. Android app, then the phone step of the first-visit experience.
5. iPhone app.
6. Transfers without a shared network, pair by pair.

Notifications between any devices (section 5) do not depend on the apps and can be done at any point.

## To decide

- Whether to make the protocol compatible with LocalSend, an existing open-source app of the same kind, so that Perekin can exchange files with it.
