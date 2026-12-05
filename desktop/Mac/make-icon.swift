import AppKit

// The tile combines the studio waveform and the two lines of a bilingual cue.
let directory = URL(fileURLWithPath: CommandLine.arguments[1])
let gold = NSColor(srgbRed: 1, green: 0.82, blue: 0.43, alpha: 1)
let ivory = NSColor(srgbRed: 0.98, green: 0.96, blue: 0.88, alpha: 1)
func rounded(_ x: CGFloat, _ y: CGFloat, _ width: CGFloat, _ height: CGFloat, _ radius: CGFloat) -> NSBezierPath {
    NSBezierPath(roundedRect: NSRect(x: x, y: y, width: width, height: height), xRadius: radius, yRadius: radius)
}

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
        let tile = rounded(7, 7, 114, 114, 25)
        let top = NSColor(srgbRed: 0.24, green: 0.33, blue: 0.29, alpha: 1)
        let bottom = NSColor(srgbRed: 0.08, green: 0.11, blue: 0.10, alpha: 1)
        NSGradient(starting: bottom, ending: top)!.draw(in: tile, angle: 70)
        NSColor(white: 1, alpha: 0.16).setStroke()
        tile.lineWidth = 1
        tile.stroke()

        gold.setFill()
        for (i, h) in [18, 32, 48, 35, 21].enumerated() {
            let height = CGFloat(h)
            rounded(CGFloat(29 + 15 * i), 76 - height / 2, 10, height, 5).fill()
        }
        ivory.setFill()
        rounded(29, 37, 70, 6, 3).fill()
        gold.setFill()
        rounded(29, 25, 48, 6, 3).fill()

        let suffix = scale == 2 ? "@2x" : ""
        let file = directory.appendingPathComponent("icon_\(pointSize)x\(pointSize)\(suffix).png")
        try bitmap.representation(using: .png, properties: [:])!.write(to: file)
    }
}
