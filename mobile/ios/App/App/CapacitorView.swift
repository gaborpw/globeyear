import SwiftUI
import Capacitor

/// Capacitor's own, with the app's one plugin added to those that come as packages.
private final class BridgeViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(WidgetRecordPlugin())
        // The launch screen's paper, light or dark with the iPhone, until the page has drawn its own.
        webView?.backgroundColor = UIColor(named: "LaunchPaper")
        webView?.scrollView.backgroundColor = UIColor(named: "LaunchPaper")
    }
}

public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> CAPBridgeViewController {
        BridgeViewController()
    }

    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}
