// Share menu extension: passes the chosen file to the AnyDrop app and closes at once.
import Cocoa
import UniformTypeIdentifiers

@objc(ShareViewController)
final class ShareViewController: NSViewController {
  override func loadView() {
    view = NSView(frame: NSRect(x: 0, y: 0, width: 1, height: 1))
  }

  override func viewDidAppear() {
    super.viewDidAppear()
    let items = extensionContext?.inputItems as? [NSExtensionItem] ?? []
    let providers = items.flatMap { $0.attachments ?? [] }
    let type = UTType.fileURL.identifier
    guard let provider = providers.first(where: { $0.hasItemConformingToTypeIdentifier(type) }) else { return finish() }
    provider.loadItem(forTypeIdentifier: type, options: nil) { item, _ in
      let url = (item as? URL) ?? (item as? Data).flatMap { URL(dataRepresentation: $0, relativeTo: nil) }
      DispatchQueue.main.async {
        // The app reads the file by its path, so only the path has to cross over.
        var link = URLComponents(string: "anydrop://share")!
        link.queryItems = [URLQueryItem(name: "path", value: url?.path ?? "")]
        if url != nil, let target = link.url { NSWorkspace.shared.open(target) }
        self.finish()
      }
    }
  }

  private func finish() {
    extensionContext?.completeRequest(returningItems: nil, completionHandler: nil)
  }
}
