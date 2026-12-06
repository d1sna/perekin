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

**First visit.** Instead of the working screen a new visitor gets a few short steps, one at a time, and each is answered once on that device: on a Mac the app (**Install** copies the install command and shows the three steps to run it in Terminal) and how sending through Share works; in Chrome or Edge on Windows, Linux and Android installing the site as an app; on an iPhone adding the site to the Home Screen; then notifications. **Continue on the site** answers them all.

**Share menu.** Installed as an app from Chrome or Edge, the site registers as a share target: Share → Perekin in the system menu opens it with the files already chosen. The service worker keeps the shared files in IndexedDB for the page to pick up. Safari does not let sites receive shared files, so this does not work on an iPhone.

**Usage statistics.** The published site counts visits and a few anonymous events with Umami, without cookies: first-visit answers, devices found, files chosen, connections, the network path and finished or failed transfers. Events never carry file names, links, device names or addresses, and sizes go in rough buckets. The site ID is `statsId` in `web/index.html`; nothing is loaded while it is empty or on any other host.

**Known devices.** A device this browser has exchanged files with stays in the list as "offline" when it is away; devices that were only seen nearby are not remembered. Files sent to an offline device wait on the page and go as soon as that device opens Perekin.

**Notifications.** When a Mac running the Perekin app is on the network, the start screen offers to turn notifications on. A page cannot send notifications itself, so they are delivered by that app: on every send the sending page asks it to notify the receiving device. A notification from the Mac's own file carries the file and starts the download when tapped; one sent on behalf of another device opens the site, where the files then arrive. Without a Mac app on the network nothing is notified and the receiving device is simply waited for. On an iPhone or iPad notifications work only after the site is added to the Home Screen.

- Files travel directly between the two browsers over WebRTC and are not stored on a server. On the same Wi-Fi network the browsers normally pick a path inside the local network; the header shows which path is in use (local network, direct over the internet, or a relay).
- The page uses the public PeerJS service to introduce the devices to each other, so both need internet access to connect.
- Nearby devices find each other without a server of their own: every page asks a public service (Cloudflare, with ipify as a fallback) for the network's public IPv4 address and joins a PeerJS room named after a hash of it. Only pages that are open are listed, and a connection from the list has to be accepted by hand. Several tabs of one browser are one device: it is listed once and reached through the tab used last, and a page does not list the other tabs of its own browser. Networks that share one public address, such as a mobile carrier or a large office, share one list, so accept only devices you recognise. An invite link carries a one-time token and connects without asking.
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

Install it with one line in Terminal (the web version shows the same line on a Mac under **Perekin app for Mac**):

```sh
curl -fsSL https://d1sna.github.io/perekin/install.sh | bash
```

The script downloads the app from the latest release into Applications and opens it. The app runs its server on Node.js: one that is already installed (version 20 or newer) is used, otherwise the script fetches a private copy from nodejs.org into `~/Library/Application Support/Perekin/node` and checks its checksum. Running the line again updates the app.

- The app is one small window styled after the macOS AirDrop sheet, with the devices that are online: every device on the same network that has the web version open. Click a device and choose a file, or drop a file on it, and the file is offered to that device; when its user agrees, it downloads straight from the Mac at the speed of the local network.
- A file can also come first: drop it on the window or the Dock icon, or choose **Share → Perekin** in Finder, then click who gets it.
- A device that allowed notifications is notified on every send, whether its site is open or not.
- Devices the Mac has exchanged files with stay in the window as "offline" when they are away; clicking one opens the file dialog. If the device allowed notifications it is notified together with the file, otherwise the file is offered as soon as the device opens the site.
- The app itself appears in the nearby list of the web version as "Mac (Perekin)". A web page can send files to it: after **Accept** in the app they are saved to Downloads.
- **QR code and other ways** opens the classic view: a QR code for the chosen file and a tab for receiving by link, both working without the web version.
- Opening the app starts the server at http://127.0.0.1:43128/, quitting it stops the server; closing the window keeps it running and a click on the Dock icon brings the window back.
- If Perekin is missing from the Share menu, enable it in System Settings → General → Login Items & Extensions → Sharing.

To build the app from source instead, run `npm run build:app`: it needs the Xcode Command Line Tools and creates `dist/Perekin.app` for Apple silicon and Intel Macs, plus `dist/Perekin.zip`, the archive attached to a release. The app is signed ad hoc, not with an Apple developer certificate; installed by the script it starts without warnings, while a copy downloaded with a browser has to be confirmed on first launch.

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

The app also passes on notifications for web pages, which cannot send them themselves, and keeps the list of devices it has exchanged files with in the same file. A web page can ask the app to notify it. The page then subscribes to Web Push with the Mac's own public key and hands the subscription to the app; the Mac keeps its key pair and the list of such devices in `~/Library/Application Support/Perekin/push.json`. In the app those devices stay under the QR code as "offline" with a **Call** button, which sends a notification through the browser's push service (Google, Mozilla, Apple or Microsoft). The message is encrypted for the device (RFC 8291) and signed with the Mac's key (RFC 8292); it carries the text of the notification and the local link of the file being sent. A device whose subscription has expired is dropped from the list.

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

## Layout

- `bidirectional/mobile-server.cjs` — server: control page, sharing, drag-and-drop staging.
- `bidirectional/push.cjs` — Web Push sending for the Mac app.
- `bidirectional/receive.cjs` — uploads to the Mac and the renderer of the page for the other device.
- `bidirectional/index.html` — page for the Mac.
- `bidirectional/receive.html` — page for the other device (upload, download and expired-link views).
- `web/` — static peer-to-peer web version.
- `packaging/mac/` and `scripts/build-mac-app.sh` — sources and build script of the Mac app.
- `vendor/QRCode` — QR code generator.
