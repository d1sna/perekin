// Renders an SVG to a square PNG with a transparent background: swift render-icon.swift <svg> <png> <size>
// Quick Look thumbnails cannot be used for this because they are drawn on opaque white.
import Cocoa

let arguments = CommandLine.arguments
guard arguments.count == 4, let size = Int(arguments[3]),
      let image = NSImage(contentsOf: URL(fileURLWithPath: arguments[1])),
      let bitmap = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: size, pixelsHigh: size, bitsPerSample: 8,
                                    samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB,
                                    bytesPerRow: 0, bitsPerPixel: 0)
else {
  FileHandle.standardError.write(Data("usage: render-icon.swift <svg> <png> <size>\n".utf8))
  exit(1)
}
bitmap.size = NSSize(width: size, height: size)
NSGraphicsContext.saveGraphicsState()
NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: bitmap)
image.draw(in: NSRect(x: 0, y: 0, width: size, height: size), from: .zero, operation: .copy, fraction: 1)
NSGraphicsContext.restoreGraphicsState()
try bitmap.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: arguments[2]))
