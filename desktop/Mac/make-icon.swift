import AppKit

// Render the same five-bar waveform used in the sidebar.
let directory = URL(fileURLWithPath: CommandLine.arguments[1])
for pointSize in [16, 32, 128, 256, 512] {
    for scale in [1, 2] {
        let pixels = pointSize * scale
        let bitmap = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: pixels, pixelsHigh: pixels,
            bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB,
            bytesPerRow: 0, bitsPerPixel: 0)!
        let context = NSGraphicsContext(bitmapImageRep: bitmap)!
        NSGraphicsContext.current = context
        let factor = CGFloat(pixels) / 128
        context.cgContext.scaleBy(x: factor, y: factor)
        NSColor(srgbRed: 0.125, green: 0.145, blue: 0.141, alpha: 1).setFill()
        NSBezierPath(roundedRect: NSRect(x: 7, y: 7, width: 114, height: 114), xRadius: 26, yRadius: 26).fill()
        NSColor(srgbRed: 1.0, green: 0.831, blue: 0.467, alpha: 1).setFill()
        for (i, height) in [19, 40, 68, 43, 23].enumerated() {
            let rect = NSRect(x: CGFloat(29 + i * 15), y: 64 - CGFloat(height)/2, width: 10, height: CGFloat(height))
            NSBezierPath(roundedRect: rect, xRadius: 5, yRadius: 5).fill()
        }
        let suffix = scale == 2 ? "@2x" : ""
        let file = directory.appendingPathComponent("icon_\(pointSize)x\(pointSize)\(suffix).png")
        try bitmap.representation(using: .png, properties: [:])!.write(to: file)
    }
}
