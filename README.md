# Perekin

Send files straight from one device to another, without uploading them to a cloud. There are two ways to use it:

- **Web version** — a static page for any two devices with a browser. Nothing to install.
- **Local app for a Mac** — a small Node.js server on the Mac. The other device (a phone, a tablet or another computer) downloads and uploads over plain HTTP inside the local network, which is the fastest option for large files.

## Web version

Live at https://d1sna.github.io/perekin/

Open the page on the sending device. It lists the devices nearby at once: **Send a file** next to one opens the file dialog and the chosen files go to that device, or choose the files first and then pick who gets them. With files chosen the page shows:

- **Device nearby** — a device on the same network that has the page open. Press **Send** next to it; once its user accepts, the files go there at once.
- **QR code or link** — scan the code with the receiving device (or open the link there) and the files go there as soon as it connects. This also works across different networks.

After that the two devices stay connected and either side can send more files. A device that only waits for files just keeps the page open; it can also show its own QR code for the sender to scan.

**Notifications.** When a Mac running the Perekin app is nearby, the start screen offers **Get notifications from the Mac**. After that the Mac can call this device while the site is closed: a notification asks to open Perekin, and once the site is open the Mac's offer arrives by itself. On an iPhone or iPad this works only after the site is added to the Home Screen.

- Files travel directly between the two browsers over WebRTC and are not stored on a server. On the same Wi-Fi network the browsers normally pick a path inside the local network; the header shows which path is in use (local network, direct over the internet, or a relay).
- The page uses the public PeerJS service to introduce the devices to each other, so both need internet access to connect.
- Nearby devices find each other without a server of their own: every page asks a public service (Cloudflare, with ipify as a fallback) for the network's public IPv4 address and joins a PeerJS room named after a hash of it. Only pages that are open are listed, and a connection from the list has to be accepted by hand. Networks that share one public address, such as a mobile carrier or a large office, share one list, so accept only devices you recognise. An invite link carries a one-time token and connects without asking.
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

This creates `dist/Perekin.app`; move it to Applications and open it once. Building needs the Xcode Command Line Tools (`xcode-select --install`); the app uses the Node.js already installed on the Mac.

- The app is a single small window with the transfer page, without browser chrome. Opening it starts the server at http://127.0.0.1:43128/, quitting it stops the server; closing the window keeps the server running and a click on the Dock icon brings the window back.
- To send a file: drop it on the window or on the Dock icon, or choose **Share → Perekin** in Finder's context menu. The file is shared straight from disk.
- Devices on the same network that have the web version open are listed on the start screen: **Send a file** next to one opens the file dialog and the chosen file goes to that device. The same devices appear under the QR code once a file is chosen another way. **Send** asks such a device whether it wants the file; when its user agrees, a tab opens there, the download starts by itself straight from the Mac at the speed of the local network, and the tab closes.
- The app itself appears in the nearby list of the web version as "Mac (Perekin)". A web page can send files to it: after **Accept** in the app they arrive over the web version's WebRTC channel and are saved to Downloads.
- The app switches its Share menu item on when it starts. If Perekin is still missing from the menu, enable it in System Settings → General → Login Items & Extensions → Sharing.

The app is signed ad hoc, not with an Apple developer certificate, so it runs as is on the Mac that built it, while another Mac will ask to confirm the first launch and may not load the Share extension. Rebuild the app after changing the server or the pages: it carries its own copy of them.

### Sending from the Mac

1. On the **Send** tab click **Choose a file** and pick it in the macOS dialog, or drop a file anywhere in the window.
2. Scan the QR code with the other device (or open the copied link there) and tap **Download** on the page that opens.
3. The Mac page shows whether the other device opened the link, the progress with speed and time left, and when the transfer finished.

A file picked in the dialog is read straight from disk: no copy is made and there is no size limit. Leave the original in place and unchanged until the download finishes. A dropped file is first copied to an anonymous temporary file, so it needs free space equal to its size; the copy is released when sharing stops.

The link stays valid until you press **Stop sharing**, choose another file or stop the server. Stopping also interrupts downloads in flight. An interrupted download can be resumed from the same link if the browser on the other device supports HTTP Range.

### Receiving on the Mac

1. Open the **Receive** tab. A one-time link is created and shown as a QR code.
2. Scan it with the other device, choose a file there and tap **Send to Mac**.
3. The file is saved to `~/Downloads`. If the name is taken, a numeric suffix is added. **Show in Finder** reveals it.

The link accepts one upload and must be used within five minutes. A canceled or interrupted upload leaves nothing behind.

### Nearby devices

To find devices nearby, the local app does what the web version does: the server asks a public service (Cloudflare, with ipify as a fallback) for the network's public IPv4 address, and the page joins the PeerJS room named after a hash of it, loading the PeerJS library from a CDN. This is the only part of the local app that uses the internet; without it the list stays hidden and everything else works as before. The app appears to others as "Mac (Perekin)". An offer carries the file name, its size and the local download link, and the receiving page only accepts links that point into a private network. The download has to go through a separate tab because a page served over HTTPS may not fetch from a plain HTTP address in the local network.

### Notifications

A web page can ask the app to notify it. The page then subscribes to Web Push with the Mac's own public key and hands the subscription to the app; the Mac keeps its key pair and the list of such devices in `~/Library/Application Support/Perekin/push.json`. In the app those devices stay under the QR code as "offline" with a **Call** button, which sends a notification through the browser's push service (Google, Mozilla, Apple or Microsoft). The message is encrypted for the device (RFC 8291) and signed with the Mac's key (RFC 8292); it only carries the text of the notification. A device whose subscription has expired is dropped from the list.

### Network and security

- The control page listens on loopback only. Traffic of the other device uses a separate port on the Mac's private IPv4 address; ports are assigned at every start.
- Transfers use plain HTTP, so use a trusted network. Anyone on the network who has the link can download the shared file while it is active.
- If the Mac has several networks, pick the right address from the list printed at start:

  ```sh
  LAN_IP=192.168.1.42 npm start
  ```

- If the other device cannot connect, check that both devices are on the same network, that the network does not isolate clients (guest networks often do) and that the macOS firewall allows incoming connections for Node.js.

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
- `bidirectional/push.cjs` — Web Push sending for the Mac app.
- `bidirectional/receive.cjs` — uploads to the Mac and the renderer of the page for the other device.
- `bidirectional/index.html` — page for the Mac.
- `bidirectional/receive.html` — page for the other device (upload, download and expired-link views).
- `web/` — static peer-to-peer web version.
- `packaging/mac/` and `scripts/build-mac-app.sh` — sources and build script of the Mac app.
- `vendor/QRCode` — QR code generator.
