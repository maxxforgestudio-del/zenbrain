// ZenBrain for Mac: a small native window onto your ZenBrain server.
// The site login is kept in the macOS Keychain (encrypted by macOS), never in a file.
// Build: ./build.sh            (optional: ./build.sh https://your-zenbrain-host)
import Cocoa
import WebKit
import Security

// MARK: - Keychain (one login per server host)

enum Keychain {
    static func load(host: String) -> (String, String)? {
        let q: [String: Any] = [kSecClass as String: kSecClassInternetPassword, kSecAttrServer as String: host,
                                kSecReturnAttributes as String: true, kSecReturnData as String: true, kSecMatchLimit as String: kSecMatchLimitOne]
        var item: CFTypeRef?
        guard SecItemCopyMatching(q as CFDictionary, &item) == errSecSuccess, let d = item as? [String: Any],
              let user = d[kSecAttrAccount as String] as? String, let data = d[kSecValueData as String] as? Data,
              let pw = String(data: data, encoding: .utf8) else { return nil }
        return (user, pw)
    }
    static func save(host: String, user: String, password: String) {
        delete(host: host)
        let add: [String: Any] = [kSecClass as String: kSecClassInternetPassword, kSecAttrServer as String: host,
                                  kSecAttrAccount as String: user, kSecValueData as String: Data(password.utf8),
                                  kSecAttrLabel as String: "ZenBrain (\(host))"]
        SecItemAdd(add as CFDictionary, nil)
    }
    static func delete(host: String) {
        SecItemDelete([kSecClass as String: kSecClassInternetPassword, kSecAttrServer as String: host] as CFDictionary)
    }
}

// MARK: - App

final class AppDelegate: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate {
    var window: NSWindow!
    var web: WKWebView!
    var triedSaved = false

    var serverURL: URL? {
        if let s = UserDefaults.standard.string(forKey: "ServerURL"), let u = URL(string: s) { return u }
        if let s = Bundle.main.object(forInfoDictionaryKey: "ZBServerURL") as? String, !s.isEmpty, let u = URL(string: s) { return u }
        return nil
    }

    func applicationDidFinishLaunching(_ n: Notification) {
        buildMenu()
        let cfg = WKWebViewConfiguration()
        cfg.websiteDataStore = .default()
        web = WKWebView(frame: .zero, configuration: cfg)
        web.navigationDelegate = self
        web.uiDelegate = self
        web.allowsMagnification = true
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1280, height: 820),
                          styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView], backing: .buffered, defer: false)
        window.title = "ZenBrain"
        window.titlebarAppearsTransparent = true
        window.backgroundColor = NSColor(red: 0.165, green: 0.06, blue: 0.21, alpha: 1)
        window.contentView = web
        window.setFrameAutosaveName("ZenBrainMain")
        window.center()
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        if serverURL == nil { askServer() } else { loadHome() }
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ s: NSApplication) -> Bool { true }

    func loadHome() { if let u = serverURL { triedSaved = false; web.load(URLRequest(url: u)) } }

    // Site login (HTTP Basic): use the Keychain, ask once if missing or wrong.
    func webView(_ webView: WKWebView, didReceive challenge: URLAuthenticationChallenge,
                 completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void) {
        let space = challenge.protectionSpace
        guard space.authenticationMethod == NSURLAuthenticationMethodHTTPBasic else { completionHandler(.performDefaultHandling, nil); return }
        let host = space.host
        if challenge.previousFailureCount == 0, let (u, p) = Keychain.load(host: host) {
            completionHandler(.useCredential, URLCredential(user: u, password: p, persistence: .forSession)); return
        }
        if challenge.previousFailureCount > 0 { Keychain.delete(host: host) }
        guard let (u, p) = askLogin(host: host, failed: challenge.previousFailureCount > 0) else { completionHandler(.cancelAuthenticationChallenge, nil); return }
        Keychain.save(host: host, user: u, password: p)
        completionHandler(.useCredential, URLCredential(user: u, password: p, persistence: .forSession))
    }

    // Links to other sites open in the default browser; the OAuth approval page stays in-app.
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if let u = action.request.url, let home = serverURL, u.host != nil, u.host != home.host, action.navigationType == .linkActivated {
            NSWorkspace.shared.open(u); decisionHandler(.cancel); return
        }
        decisionHandler(.allow)
    }
    func webView(_ webView: WKWebView, createWebViewWith c: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures f: WKWindowFeatures) -> WKWebView? {
        if let u = action.request.url { NSWorkspace.shared.open(u) }
        return nil
    }
    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let a = NSAlert(); a.messageText = message; a.addButton(withTitle: "OK"); a.addButton(withTitle: "Cancel")
        completionHandler(a.runModal() == .alertFirstButtonReturn)
    }
    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let a = NSAlert(); a.messageText = message; a.runModal(); completionHandler()
    }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation n: WKNavigation!, withError error: Error) {
        let e = error as NSError
        if e.code == NSURLErrorCancelled { return }
        web.loadHTMLString("""
        <body style="font:16px system-ui;background:#2a0f35;color:#fff0f7;display:grid;place-items:center;height:90vh;text-align:center">
        <div><h2>Can't reach ZenBrain</h2><p>\(e.localizedDescription)</p><p>Check your internet connection, then press ⌘R.</p></div></body>
        """, baseURL: nil)
    }

    // MARK: dialogs

    func askLogin(host: String, failed: Bool) -> (String, String)? {
        let a = NSAlert()
        a.messageText = failed ? "That login didn't work" : "Sign in to ZenBrain"
        a.informativeText = "Your ZenBrain site login for \(host). It's saved in your Mac's Keychain."
        let user = NSTextField(frame: NSRect(x: 0, y: 30, width: 260, height: 24)); user.placeholderString = "Username"
        let pass = NSSecureTextField(frame: NSRect(x: 0, y: 0, width: 260, height: 24)); pass.placeholderString = "Password"
        let box = NSView(frame: NSRect(x: 0, y: 0, width: 260, height: 56)); box.addSubview(user); box.addSubview(pass)
        a.accessoryView = box
        a.addButton(withTitle: "Sign in"); a.addButton(withTitle: "Cancel")
        a.window.initialFirstResponder = user
        guard a.runModal() == .alertFirstButtonReturn, !user.stringValue.isEmpty else { return nil }
        return (user.stringValue, pass.stringValue)
    }

    @objc func askServer() {
        let a = NSAlert()
        a.messageText = "Your ZenBrain address"
        a.informativeText = "The web address of your ZenBrain server, e.g. https://brain.example.com"
        let f = NSTextField(frame: NSRect(x: 0, y: 0, width: 300, height: 24)); f.stringValue = serverURL?.absoluteString ?? "https://"
        a.accessoryView = f
        a.addButton(withTitle: "Open"); a.addButton(withTitle: "Cancel")
        if a.runModal() == .alertFirstButtonReturn, let u = URL(string: f.stringValue.trimmingCharacters(in: .whitespaces)), u.scheme == "https" || u.host == "localhost" || u.host == "127.0.0.1" {
            UserDefaults.standard.set(u.absoluteString, forKey: "ServerURL"); loadHome()
        } else if serverURL == nil { NSApp.terminate(nil) }
    }
    @objc func signOut() {
        if let h = serverURL?.host { Keychain.delete(host: h) }
        WKWebsiteDataStore.default().removeData(ofTypes: WKWebsiteDataStore.allWebsiteDataTypes(), modifiedSince: .distantPast) { [weak self] in
            let a = NSAlert(); a.messageText = "Signed out. Quit and reopen ZenBrain to sign in again."; a.runModal(); _ = self
        }
    }
    @objc func reload() { web.reload() }
    @objc func goHome() { loadHome() }
    @objc func openConnections() { if let u = serverURL { web.load(URLRequest(url: u.appendingPathComponent("connections"))) } }
    @objc func openInBrowser() { if let u = web.url { NSWorkspace.shared.open(u) } }
    @objc func zoomIn() { web.pageZoom += 0.1 }
    @objc func zoomOut() { web.pageZoom = max(0.5, web.pageZoom - 0.1) }
    @objc func zoomReset() { web.pageZoom = 1 }

    func buildMenu() {
        let main = NSMenu()
        func add(_ title: String, _ items: [NSMenuItem]) { let m = NSMenuItem(); m.submenu = NSMenu(title: title); items.forEach { m.submenu!.addItem($0) }; main.addItem(m) }
        func item(_ t: String, _ s: Selector?, _ k: String, _ mods: NSEvent.ModifierFlags = .command) -> NSMenuItem { let i = NSMenuItem(title: t, action: s, keyEquivalent: k); i.keyEquivalentModifierMask = mods; return i }
        add("ZenBrain", [item("About ZenBrain", #selector(NSApplication.orderFrontStandardAboutPanel(_:)), ""), .separator(),
                         item("Change Server…", #selector(askServer), ""), item("Sign Out", #selector(signOut), ""), .separator(),
                         item("Hide ZenBrain", #selector(NSApplication.hide(_:)), "h"), item("Quit ZenBrain", #selector(NSApplication.terminate(_:)), "q")])
        add("Edit", [item("Undo", Selector(("undo:")), "z"), item("Redo", Selector(("redo:")), "z", [.command, .shift]), .separator(),
                     item("Cut", #selector(NSText.cut(_:)), "x"), item("Copy", #selector(NSText.copy(_:)), "c"),
                     item("Paste", #selector(NSText.paste(_:)), "v"), item("Select All", #selector(NSText.selectAll(_:)), "a")])
        add("View", [item("Home", #selector(goHome), "0", [.command, .shift]), item("Reload", #selector(reload), "r"), .separator(),
                     item("Connected AIs", #selector(openConnections), ""), item("Open in Browser", #selector(openInBrowser), ""), .separator(),
                     item("Zoom In", #selector(zoomIn), "+"), item("Zoom Out", #selector(zoomOut), "-"), item("Actual Size", #selector(zoomReset), "0"),
                     .separator(), item("Enter Full Screen", #selector(NSWindow.toggleFullScreen(_:)), "f", [.command, .control])])
        add("Window", [item("Minimize", #selector(NSWindow.miniaturize(_:)), "m"), item("Close", #selector(NSWindow.performClose(_:)), "w")])
        NSApp.mainMenu = main
    }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
