import SwiftUI

struct ContentView: View {
    @AppStorage("vell_server_url") private var savedURL: String = ""
    @State private var urlInput: String = ""
    @State private var loadError: String? = nil
    @State private var reloadToken: UUID = UUID()
    @State private var showServerSheet: Bool = false

    private var activeURL: URL? {
        let trimmed = savedURL.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, let url = URL(string: trimmed),
              let scheme = url.scheme?.lowercased(), scheme == "https" || scheme == "http",
              url.host != nil else {
            return nil
        }
        return url
    }

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()

            if let url = activeURL {
                VellWebView(
                    url: url,
                    reloadToken: reloadToken,
                    onError: { message in loadError = message },
                    onLoaded: { loadError = nil }
                )
                .ignoresSafeArea()

                if let error = loadError {
                    offlineOverlay(message: error)
                }
            } else {
                setupView
            }
        }
        .preferredColorScheme(.dark)
        .sheet(isPresented: $showServerSheet) {
            serverSheet
        }
        .onAppear {
            if urlInput.isEmpty { urlInput = savedURL }
        }
    }

    private var setupView: some View {
        VStack(alignment: .leading, spacing: 20) {
            Spacer()

            VStack(alignment: .leading, spacing: 8) {
                Text("Vell")
                    .font(.system(size: 32, weight: .bold))
                    .foregroundStyle(.white)
                Text("Enter your private Tailscale HTTPS address to connect to Vell on your Mac or Linux machine.")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
            }

            VStack(alignment: .leading, spacing: 10) {
                TextField("https://your-mac.tailnet.ts.net", text: $urlInput)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .keyboardType(.URL)
                    .submitLabel(.go)
                    .padding(14)
                    .background(Color(white: 0.1))
                    .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                    .overlay(
                        RoundedRectangle(cornerRadius: 12, style: .continuous)
                            .stroke(Color.white.opacity(0.14), lineWidth: 1)
                    )
                    .onSubmit(saveServerURL)

                Button(action: saveServerURL) {
                    Text("Connect")
                        .font(.headline)
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 14)
                        .background(Color.white)
                        .foregroundStyle(.black)
                        .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                }
                .disabled(normalizedURL(from: urlInput) == nil)
                .opacity(normalizedURL(from: urlInput) == nil ? 0.45 : 1)
            }

            Spacer()
        }
        .padding(24)
        .frame(maxWidth: 420)
    }

    private func offlineOverlay(message: String) -> some View {
        VStack(spacing: 16) {
            Text("Can't reach Vell")
                .font(.headline)
                .foregroundStyle(.white)
            Text(message)
                .font(.footnote)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
                .padding(.horizontal, 12)
            HStack(spacing: 12) {
                Button("Change Server") {
                    urlInput = savedURL
                    showServerSheet = true
                }
                .buttonStyle(.bordered)
                .tint(.white)

                Button("Retry") {
                    loadError = nil
                    reloadToken = UUID()
                }
                .buttonStyle(.borderedProminent)
                .tint(.white)
                .foregroundStyle(.black)
            }
        }
        .padding(24)
        .background(Color(white: 0.08))
        .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 16, style: .continuous)
                .stroke(Color.white.opacity(0.12), lineWidth: 1)
        )
        .padding(24)
    }

    private var serverSheet: some View {
        NavigationStack {
            Form {
                Section("Vell Remote URL") {
                    TextField("https://your-mac.tailnet.ts.net", text: $urlInput)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .keyboardType(.URL)
                }
            }
            .navigationTitle("Server")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { showServerSheet = false }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save") {
                        saveServerURL()
                        showServerSheet = false
                    }
                    .disabled(normalizedURL(from: urlInput) == nil)
                }
            }
        }
        .presentationDetents([.medium])
    }

    private func normalizedURL(from raw: String) -> String? {
        var text = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { return nil }
        if !text.contains("://") { text = "https://" + text }
        guard let url = URL(string: text),
              let scheme = url.scheme?.lowercased(), (scheme == "https" || scheme == "http"),
              url.host != nil else {
            return nil
        }
        return url.absoluteString
    }

    private func saveServerURL() {
        guard let normalized = normalizedURL(from: urlInput) else { return }
        savedURL = normalized
        loadError = nil
        reloadToken = UUID()
    }
}
