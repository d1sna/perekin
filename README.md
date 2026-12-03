# AnyDrop

Send files straight from one device to another, without uploading them to a cloud. There are two ways to use it:

- **Web version** — a static page for any two devices with a browser. Nothing to install.
- **Local app for a Mac** — a small Node.js server on the Mac. The phone downloads and uploads over plain HTTP inside the local network, which is the fastest option for large files.

## Web version

Live at https://d1sna.github.io/anydrop/

Open the page on one device, then scan its QR code (or open its link) on the other. Once the two browsers are connected, either side can send files to the other, several at a time.

- Files travel directly between the two browsers over WebRTC and are not stored on a server. On the same Wi-Fi network the browsers normally pick a path inside the local network; the header shows which path is in use (local network, direct over the internet, or a relay).
- The page uses the public PeerJS service to introduce the devices to each other, so both need internet access to connect.
- A received file is written to the browser's private storage as it arrives and is then saved to Downloads, so large files are limited by free disk space (about twice the file size while saving), not by memory. Browsers without that storage API fall back to memory.
- File data is spread over several parallel connections. Speed is still bounded by WebRTC data channels and is lower than a plain download inside the local network; the page shows the current rate.
- Keep both pages open and in the foreground during a transfer. The page keeps the screen awake while a transfer runs where the browser allows it.

The page lives in `web/` and is published with GitHub Pages from the `gh-pages` branch:

```sh
git subtree push --prefix web origin gh-pages
```

`web/qrcode.js` is generated from `vendor/QRCode` by `node scripts/build-web-qr.cjs`.

## Local app for a Mac

Requires Node.js 20 or newer. The QR generator is vendored, so there is nothing to install and no internet access is needed. From the project folder:

```sh
npm start
```

Open the `127.0.0.1` address printed in the terminal in a browser on the Mac. Both devices must be on the same Wi-Fi network (or the Mac on the phone's hotspot). The interface is available in English and Russian.

### Mac app

To use the local app without a terminal or a browser, build it once:

```sh
npm run build:app
```

This creates `dist/AnyDrop.app`; move it to Applications and open it once. Building needs the Xcode Command Line Tools (`xcode-select --install`); the app uses the Node.js already installed on the Mac.

- The app is a single small window with the transfer page, without browser chrome. Opening it starts the server at http://127.0.0.1:43128/, quitting it stops the server; closing the window keeps the server running and a click on the Dock icon brings the window back.
- To send a file: drop it on the window or on the Dock icon, or choose **Share → AnyDrop** in Finder's context menu. The file is shared straight from disk.
- If AnyDrop is missing from the Share menu, enable it in System Settings → General → Login Items & Extensions → Sharing.

The app is signed ad hoc, not with an Apple developer certificate, so it runs as is on the Mac that built it, while another Mac will ask to confirm the first launch and may not load the Share extension. Rebuild the app after changing the server or the pages: it carries its own copy of them.

### Mac to phone

1. On the **To phone** tab click **Choose a file** and pick it in the macOS dialog, or drop a file anywhere in the window.
2. Scan the QR code with the phone camera and tap **Download** on the page that opens.
3. The Mac page shows whether the phone opened the link, the download progress and when it finished.

A file picked in the dialog is read straight from disk: no copy is made and there is no size limit. Leave the original in place and unchanged until the download finishes. A dropped file is first copied to an anonymous temporary file, so it needs free space equal to its size; the copy is released when sharing stops.

The link stays valid until you press **Stop sharing**, choose another file or stop the server. Stopping also interrupts downloads in flight. An interrupted download can be resumed from the same link if the phone browser supports HTTP Range.

### Phone to Mac

1. Open the **To Mac** tab. A one-time link is created and shown as a QR code.
2. Scan it with the phone camera, choose a file and tap **Send to Mac**.
3. The file is saved to `~/Downloads`. If the name is taken, a numeric suffix is added. **Show in Finder** reveals it.

The link accepts one upload and must be used within five minutes. A canceled or interrupted upload leaves nothing behind.

### Network and security

- The control page listens on loopback only. Phone traffic uses a separate port on the Mac's private IPv4 address; ports are assigned at every start.
- Transfers use plain HTTP, so use a trusted network. Anyone on the network who has the link can download the shared file while it is active.
- If the Mac has several networks, pick the right address from the list printed at start:

  ```sh
  LAN_IP=192.168.1.42 npm start
  ```

- If the phone cannot connect, check that both devices are on the same network, that the network does not isolate clients (guest networks often do) and that the macOS firewall allows incoming connections for Node.js.

### Development

```sh
npm run dev
```

Opens the app at the fixed address http://127.0.0.1:43127/. Saving `bidirectional/index.html` reloads the open page within a second and keeps the active share. Saving server code (`bidirectional/mobile-server.cjs`, `bidirectional/receive.cjs`) restarts the server, which revokes links and interrupts transfers. Running the command again while it is active prints the address of the running instance.

On this Mac a dev instance may also run in the background under launchd; the label below is the one it was registered with:

```sh
launchctl kickstart -k "gui/$(id -u)/local.mac-android-file-transfer.main43127"
```

```sh
launchctl remove local.mac-android-file-transfer.main43127
```

The first command restarts it, the second stops it.

## Layout

- `bidirectional/mobile-server.cjs` — server: control page, sharing, drag-and-drop staging.
- `bidirectional/receive.cjs` — phone-to-Mac uploads and the phone page renderer.
- `bidirectional/index.html` — page for the Mac.
- `bidirectional/receive.html` — page for the phone (upload, download and expired-link views).
- `web/` — static peer-to-peer web version.
- `packaging/mac/` and `scripts/build-mac-app.sh` — sources and build script of the Mac app.
- `vendor/QRCode` — QR code generator.
