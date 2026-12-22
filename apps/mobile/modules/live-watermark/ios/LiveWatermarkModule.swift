import ExpoModulesCore
import UIKit

/**
 * CLAUDE.md rule 3 for live classes: Zoom's meeting screen is presented by the SDK over our
 * React Native view, so the RN watermark can't be seen. While a class is open this puts the
 * same sliding watermark in its own window above everything (touches pass through).
 */
public class LiveWatermarkModule: Module {
  public func definition() -> ModuleDefinition {
    Name("LiveWatermark")

    Function("show") { (name: String, detail: String) in
      DispatchQueue.main.async { LiveWatermarkWindow.shared.show(name: name, detail: detail) }
    }

    Function("hide") {
      DispatchQueue.main.async { LiveWatermarkWindow.shared.hide() }
    }

    // Quiz prompt over Zoom's meeting screen: Android only for now. On iOS the classroom shows
    // the prompt when the learner comes back from the meeting.
    Events("onQuizStart")
    Function("showQuizPrompt") { (_: String, _: String, _: String) in }
    Function("hideQuizPrompt") {}
    Function("returnToMeeting") { () -> Bool in false }

    Function("getZoomNativeSupport") { () -> [String: Any] in
      return [
        "supported": true,
        "processAbi": "arm64",
        "deviceAbis": ["arm64"],
        "packagedAbis": ["arm64"],
      ]
    }
  }
}

private final class LiveWatermarkWindow {
  static let shared = LiveWatermarkWindow()

  private let positions: [CGPoint] = [
    CGPoint(x: 0.08, y: 0.14), CGPoint(x: 0.32, y: 0.34), CGPoint(x: 0.12, y: 0.56),
    CGPoint(x: 0.38, y: 0.72), CGPoint(x: 0.42, y: 0.24), CGPoint(x: 0.20, y: 0.48),
  ]
  private var window: UIWindow?
  private var badge: UIView?
  private let primary = UILabel()
  private let secondary = UILabel()
  private var timer: Timer?
  private var step = 0

  func show(name: String, detail: String) {
    primary.text = name
    secondary.text = detail
    if window != nil { return }
    let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
    guard let scene = scenes.first(where: { $0.activationState == .foregroundActive }) ?? scenes.first else { return }

    let window = UIWindow(windowScene: scene)
    window.windowLevel = .alert + 1
    window.backgroundColor = .clear
    window.isUserInteractionEnabled = false
    let root = UIViewController()
    root.view.backgroundColor = .clear
    root.view.isUserInteractionEnabled = false
    root.view.accessibilityElementsHidden = true
    window.rootViewController = root

    primary.font = .systemFont(ofSize: 11, weight: .bold)
    primary.textColor = UIColor(white: 1, alpha: 0.72)
    secondary.font = .systemFont(ofSize: 10, weight: .medium)
    secondary.textColor = UIColor(white: 1, alpha: 0.58)
    let stack = UIStackView(arrangedSubviews: [primary, secondary])
    stack.axis = .vertical
    stack.translatesAutoresizingMaskIntoConstraints = false

    let badge = UIView()
    badge.backgroundColor = UIColor(red: 15 / 255, green: 11 / 255, blue: 19 / 255, alpha: 0.34)
    badge.layer.cornerRadius = 8
    badge.addSubview(stack)
    NSLayoutConstraint.activate([
      stack.leadingAnchor.constraint(equalTo: badge.leadingAnchor, constant: 10),
      stack.trailingAnchor.constraint(equalTo: badge.trailingAnchor, constant: -10),
      stack.topAnchor.constraint(equalTo: badge.topAnchor, constant: 5),
      stack.bottomAnchor.constraint(equalTo: badge.bottomAnchor, constant: -5),
    ])
    root.view.addSubview(badge)
    badge.frame.size = badge.systemLayoutSizeFitting(UIView.layoutFittingCompressedSize)
    badge.transform = CGAffineTransform(rotationAngle: -14 * .pi / 180)

    window.isHidden = false
    self.window = window
    self.badge = badge
    move(animated: false)
    timer = Timer.scheduledTimer(withTimeInterval: 7, repeats: true) { [weak self] _ in self?.move(animated: true) }
  }

  func hide() {
    timer?.invalidate()
    timer = nil
    badge = nil
    window?.isHidden = true
    window = nil
  }

  private func move(animated: Bool) {
    guard let window = window, let badge = badge else { return }
    let bounds = window.bounds
    badge.bounds.size = badge.systemLayoutSizeFitting(UIView.layoutFittingCompressedSize)
    let pos = positions[step % positions.count]
    step += 1
    let size = badge.bounds.size
    let x = min(max(12, bounds.width * pos.x), max(12, bounds.width - size.width - 12)) + size.width / 2
    let y = min(max(12, bounds.height * pos.y), max(12, bounds.height - size.height - 12)) + size.height / 2
    let apply = { badge.center = CGPoint(x: x, y: y) }
    if animated { UIView.animate(withDuration: 0.9, animations: apply) } else { apply() }
  }
}
