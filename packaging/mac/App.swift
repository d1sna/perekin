// Perekin for Mac: a small window around the local server's page.
// It starts the Node.js server, shows the page without browser chrome, shares files dropped on the
// window or the Dock icon straight from disk, and accepts files from the Share menu extension.
import Cocoa
import WebKit

let port = 43128
let origin = "http://127.0.0.1:\(port)"

/// Web view that hands dropped files to the app, so they are shared by path instead of being copied through the page.
final class PageView: WKWebView {
  var onFiles: (([URL], NSPoint) -> Void)?

  override func performDragOperation(_ sender: NSDraggingInfo) -> Bool {
    let options: [NSPasteboard.ReadingOptionKey: Any] = [.urlReadingFileURLsOnly: true]
    if let urls = sender.draggingPasteboard.readObjects(forClasses: [NSURL.self], options: options) as? [URL], !urls.isEmpty {
      // The page gets the drop point in its own coordinates, to tell which device the file landed on.
      let point = convert(sender.draggingLocation, from: nil)
      onFiles?(urls, NSPoint(x: point.x, y: isFlipped ? point.y : bounds.height - point.y))
      return true
    }
    return super.performDragOperation(sender)
  }
}

final class AppDelegate: NSObject, NSApplicationDelegate, WKScriptMessageHandler {
  private var window: NSWindow!
  private var page: PageView!
  private var server: Process?
  private var ready = false
  private var pending: [String] = []
  private var dragMonitor: Any?
  private let stateFolder = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Application Support/Perekin")

  func applicationDidFinishLaunching(_ notification: Notification) {
    enableShareExtension()
    buildMenu()
    buildWindow()
    showStarting()
    startServer()
  }

  func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { false }

  func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows: Bool) -> Bool {
    showWindow()
    return true
  }

  func applicationWillTerminate(_ notification: Notification) {
    server?.terminate()
  }

  /// Files dropped on the Dock icon arrive as file URLs, files from the Share menu as perekin://share?path=…
  func application(_ application: NSApplication, open urls: [URL]) {
    for url in urls {
      if url.isFileURL { share(url.path); return }
      if url.scheme == "perekin", url.host == "share",
         let path = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first(where: { $0.name == "path" })?.value {
        share(path)
        return
      }
    }
  }

  /// macOS registers a new Share extension switched off; turning it on here saves a trip to System Settings.
  private func enableShareExtension() {
    let tool = Process()
    tool.executableURL = URL(fileURLWithPath: "/usr/bin/pluginkit")
    tool.arguments = ["-e", "use", "-i", "local.perekin.share"]
    tool.standardOutput = FileHandle.nullDevice
    tool.standardError = FileHandle.nullDevice
    try? tool.run()
  }

  // MARK: Window

  private func buildWindow() {
    let configuration = WKWebViewConfiguration()
    configuration.applicationNameForUserAgent = "PerekinApp"
    configuration.userContentController.add(self, name: "perekin")
    page = PageView(frame: NSRect(x: 0, y: 0, width: 380, height: 520), configuration: configuration)
    page.setValue(false, forKey: "drawsBackground")
    page.onFiles = { [weak self] urls, point in self?.share(urls[0].path, at: point) }

    window = NSWindow(contentRect: page.frame, styleMask: [.titled, .closable, .miniaturizable, .fullSizeContentView], backing: .buffered, defer: false)
    window.title = "Perekin"
    window.titleVisibility = .hidden
    window.titlebarAppearsTransparent = true
    window.isReleasedWhenClosed = false
    // Matches the page in both appearances, so there is no flash while it loads.
    window.backgroundColor = NSColor(name: nil) { appearance in
      appearance.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua
        ? NSColor(srgbRed: 0x2a / 255, green: 0x2a / 255, blue: 0x2a / 255, alpha: 1)
        : NSColor(srgbRed: 0xec / 255, green: 0xec / 255, blue: 0xec / 255, alpha: 1)
    }
    // Like the AirDrop sheet, the window has no title bar buttons; the page has a Close button and ⌘W works.
    for kind in [NSWindow.ButtonType.closeButton, .miniaturizeButton, .zoomButton] {
      window.standardWindowButton(kind)?.isHidden = true
    }
    window.contentView = page
    window.center()
    window.setFrameAutosaveName("PerekinWindowCompact")
  }

  private func showWindow() {
    window.makeKeyAndOrderFront(nil)
    NSApp.activate(ignoringOtherApps: true)
  }

  private func buildMenu() {
    let main = NSMenu()
    let app = NSMenu()
    app.addItem(withTitle: "About Perekin", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
    app.addItem(.separator())
    app.addItem(withTitle: "Hide Perekin", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
    app.addItem(withTitle: "Quit Perekin", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
    let edit = NSMenu(title: "Edit")
    edit.addItem(withTitle: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
    edit.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
    edit.addItem(withTitle: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
    edit.addItem(withTitle: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
    let windowMenu = NSMenu(title: "Window")
    windowMenu.addItem(withTitle: "Close", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
    windowMenu.addItem(withTitle: "Minimize", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
    for menu in [app, edit, windowMenu] {
      let item = NSMenuItem()
      item.submenu = menu
      main.addItem(item)
    }
    NSApp.mainMenu = main
    NSApp.windowsMenu = windowMenu
  }

  /// Messages from the page: copy a link (a web view cannot always reach the clipboard itself)
  /// or move the window after a press on an empty part of the card.
  func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
    guard let body = message.body as? [String: Any] else { return }
    if let text = body["copy"] as? String {
      NSPasteboard.general.clearContents()
      NSPasteboard.general.setString(text, forType: .string)
    }
    if body["drag"] != nil { beginWindowDrag() }
    if body["close"] != nil { window.close() }
    if body["pick"] != nil { chooseFile() }
    // The page asks for a small window for the device list and a taller one for the classic view.
    if let size = body["size"] as? [Double], size.count == 2 {
      var frame = window.frameRect(forContentRect: NSRect(x: 0, y: 0, width: size[0], height: size[1]))
      frame.origin = NSPoint(x: window.frame.minX, y: window.frame.maxY - frame.height)
      window.setFrame(frame, display: true, animate: window.isVisible)
    }
  }

  /// The page asks for a file: the native panel opens at once, unlike a dialog started through a script.
  private func chooseFile() {
    let panel = NSOpenPanel()
    panel.canChooseFiles = true
    panel.canChooseDirectories = false
    panel.allowsMultipleSelection = false
    NSApp.activate(ignoringOtherApps: true)
    panel.begin { [weak self] response in
      guard let self else { return }
      if response == .OK, let url = panel.url { self.share(url.path) }
      else { self.page.evaluateJavaScript("window.perekinPickCanceled && window.perekinPickCanceled()") }
    }
  }

  /// The web view takes every mouse event, so the window follows the pointer by hand until the button is released.
  private func beginWindowDrag() {
    guard dragMonitor == nil, NSEvent.pressedMouseButtons & 1 == 1 else { return }
    let startPointer = NSEvent.mouseLocation
    let startOrigin = window.frame.origin
    dragMonitor = NSEvent.addLocalMonitorForEvents(matching: [.leftMouseDragged, .leftMouseUp]) { [weak self] event in
      guard let self else { return event }
      if event.type == .leftMouseUp {
        if let monitor = self.dragMonitor { NSEvent.removeMonitor(monitor) }
        self.dragMonitor = nil
        return event
      }
      let pointer = NSEvent.mouseLocation
      self.window.setFrameOrigin(NSPoint(x: startOrigin.x + pointer.x - startPointer.x, y: startOrigin.y + pointer.y - startPointer.y))
      return nil
    }
  }

  // MARK: Server

  private func startServer() {
    request("GET", "/alive") { [weak self] code in
      guard let self else { return }
      // A server that is already running (for example started from a terminal) is used as is.
      if code == 200 { self.serverIsReady(); return }
      guard let node = self.findNode() else {
        self.stop("Node.js 20 or newer is required. Install it from https://nodejs.org and open Perekin again.")
        return
      }
      try? FileManager.default.createDirectory(at: self.stateFolder, withIntermediateDirectories: true)
      let log = self.stateFolder.appendingPathComponent("server.log")
      FileManager.default.createFile(atPath: log.path, contents: nil)
      let process = Process()
      process.executableURL = URL(fileURLWithPath: node)
      process.arguments = [Bundle.main.resourcePath! + "/server/bidirectional/mobile-server.cjs"]
      process.environment = ProcessInfo.processInfo.environment.merging(["PORT": String(port), "EXIT_WITH_PARENT": "1"]) { _, new in new }
      let output = try? FileHandle(forWritingTo: log)
      process.standardOutput = output
      process.standardError = output
      do { try process.run() } catch {
        self.stop("Could not start Node.js at \(node).")
        return
      }
      self.server = process
      self.waitForServer(attempt: 0, log: log)
    }
  }

  /// The server can take a while on the first launch of a new build: macOS may first ask whether Perekin
  /// may use the local network, and the server waits for that answer. So the app waits up to a minute,
  /// and if the server still is not up it offers to try again instead of quitting.
  private func waitForServer(attempt: Int, log: URL) {
    request("GET", "/alive") { [weak self] code in
      guard let self else { return }
      if code == 200 { self.serverIsReady(); return }
      if attempt > 300 || self.server?.isRunning != true {
        let tail = ((try? String(contentsOf: log, encoding: .utf8)) ?? "").split(separator: "\n").suffix(2).joined(separator: "\n")
        self.offerRetry("The server did not start.\n\(tail)")
        return
      }
      DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) { self.waitForServer(attempt: attempt + 1, log: log) }
    }
  }

  private func offerRetry(_ text: String) {
    let alert = NSAlert()
    alert.messageText = "Perekin"
    alert.informativeText = text
    alert.alertStyle = .warning
    alert.addButton(withTitle: russian ? "Повторить" : "Try Again")
    alert.addButton(withTitle: russian ? "Закрыть" : "Quit")
    if alert.runModal() == .alertFirstButtonReturn {
      server?.terminate()
      server = nil
      startServer()
    } else {
      NSApp.terminate(nil)
    }
  }

  private var russian: Bool { Locale.preferredLanguages.first?.hasPrefix("ru") == true }

  /// While the server starts, the window already shows the device list's look with the radar.
  private func showStarting() {
    let title = russian ? "Запускаем Perekin…" : "Starting Perekin…"
    let hint = russian ? "Если macOS спросит про доступ к локальной сети, разрешите его." : "If macOS asks about access to the local network, allow it."
    let html = """
    <!doctype html><html><head><meta charset="utf-8"><style>
    :root{color-scheme:light dark;--bg:#ececec;--text:#000000d9;--muted:#00000085;--accent:#007aff}
    @media(prefers-color-scheme:dark){:root{--bg:#2a2a2a;--text:#ffffffe0;--muted:#ffffff8c;--accent:#0a84ff}}
    html,body{margin:0;height:100%;background:var(--bg);color:var(--text);font:13px -apple-system,system-ui,sans-serif;-webkit-user-select:none;cursor:default}
    body{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;text-align:center;padding:0 28px;box-sizing:border-box}
    .radar{position:relative;width:44px;height:44px;margin:0 0 18px;border-radius:50%;background:color-mix(in srgb,var(--accent) 18%,transparent)}
    .radar::before,.radar::after{content:"";position:absolute;inset:0;border-radius:50%;border:2px solid var(--accent);opacity:0;animation:r 2.4s ease-out infinite}
    .radar::after{animation-delay:1.2s}
    @keyframes r{from{transform:scale(.6);opacity:.7}to{transform:scale(1.7);opacity:0}}
    b{font-size:17px}p{margin:0;color:var(--muted)}
    </style></head><body><span class="radar"></span><b>\(title)</b><p>\(hint)</p></body></html>
    """
    page.loadHTMLString(html, baseURL: nil)
    showWindow()
  }

  private func serverIsReady() {
    ready = true
    page.load(URLRequest(url: URL(string: origin + "/")!))
    showWindow()
    let waiting = pending
    pending = []
    if let path = waiting.first { share(path) }
  }

  private func findNode() -> String? {
    let home = FileManager.default.homeDirectoryForCurrentUser.path
    // The installer puts a private copy of Node.js next to the app's data when the Mac has none.
    let candidates = [home + "/Library/Application Support/Perekin/node/bin/node", "/opt/homebrew/bin/node", "/usr/local/bin/node", home + "/.volta/bin/node"]
    if let found = candidates.first(where: { FileManager.default.isExecutableFile(atPath: $0) }) { return found }
    // Version managers put node on the PATH of an interactive login shell only.
    let shell = Process()
    let pipe = Pipe()
    shell.executableURL = URL(fileURLWithPath: "/bin/zsh")
    shell.arguments = ["-lic", "command -v node"]
    shell.standardOutput = pipe
    shell.standardError = FileHandle.nullDevice
    guard (try? shell.run()) != nil else { return nil }
    shell.waitUntilExit()
    let path = String(data: pipe.fileHandleForReading.readDataToEndOfFile(), encoding: .utf8)?
      .split(separator: "\n").last.map(String.init) ?? ""
    return FileManager.default.isExecutableFile(atPath: path) ? path : nil
  }

  // MARK: Sharing

  private func share(_ path: String, at point: NSPoint? = nil) {
    guard ready else { pending = [path]; return }
    var allowed = CharacterSet.alphanumerics
    allowed.insert(charactersIn: "-_.~")
    let encoded = path.addingPercentEncoding(withAllowedCharacters: allowed) ?? ""
    request("POST", "/share", headers: ["X-File-Path": encoded]) { [weak self] code in
      guard let self else { return }
      self.showWindow()
      let place = point.map { "\($0.x),\($0.y)" } ?? ""
      self.page.evaluateJavaScript("window.perekinShared && window.perekinShared(\(place))")
      if code == 409 { self.warn("Another operation is in progress. Try again in a moment.") }
      else if code != 200 { self.warn("Could not share this item. Choose a single file, not a folder.") }
    }
  }

  private func request(_ method: String, _ path: String, headers: [String: String] = [:], done: @escaping (Int) -> Void) {
    var request = URLRequest(url: URL(string: origin + path)!, timeoutInterval: method == "GET" ? 1 : 30)
    request.httpMethod = method
    request.setValue(origin, forHTTPHeaderField: "Origin")
    for (name, value) in headers { request.setValue(value, forHTTPHeaderField: name) }
    URLSession.shared.dataTask(with: request) { _, response, _ in
      let code = (response as? HTTPURLResponse)?.statusCode ?? 0
      DispatchQueue.main.async { done(code) }
    }.resume()
  }

  private func warn(_ text: String) {
    let alert = NSAlert()
    alert.messageText = "Perekin"
    alert.informativeText = text
    alert.alertStyle = .warning
    alert.runModal()
  }

  private func stop(_ text: String) {
    warn(text)
    NSApp.terminate(nil)
  }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
