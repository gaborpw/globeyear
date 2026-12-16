// The app's side of the home screen widget: keeps the record mobile/src/widget.ts writes where the widget reads it,
// and tells the page when the widget was tapped.
import Capacitor
import WidgetKit

@objc(WidgetRecordPlugin)
class WidgetRecordPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "WidgetRecordPlugin"
    let jsName = "WidgetRecord"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "set", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clear", returnType: CAPPluginReturnPromise)
    ]

    override func load() {
        NotificationCenter.default.addObserver(self, selector: #selector(opened(_:)), name: .capacitorOpenURL, object: nil)
    }

    @objc func set(_ call: CAPPluginCall) {
        guard let record = call.getString("record") else { return call.reject("No record") }
        keep(record)
        call.resolve()
    }

    @objc func clear(_ call: CAPPluginCall) {
        keep(nil)
        call.resolve()
    }

    private func keep(_ record: String?) {
        UserDefaults(suiteName: Shared.group)?.set(record, forKey: Shared.key)
        WidgetCenter.shared.reloadAllTimelines()
    }

    /// The widget's address (GlobeyearWidget.swift) is the only one the app is opened with.
    @objc private func opened(_ notification: Notification) {
        guard let url = (notification.object as? [String: Any])?["url"] as? URL, url.scheme == "globeyear" else { return }
        // kept until the page listens: a tap may be what started the app
        notifyListeners("opened", data: [:], retainUntilConsumed: true)
    }
}
