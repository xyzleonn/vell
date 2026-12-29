# Todo

## Before announcing the beta

- [ ] Install Vell from a fresh clone on macOS and on Linux, and use it with a real Claude Code and a real Codex test account.
- [ ] Turn on private vulnerability reporting on GitHub, which `SECURITY.md` points to.
- [ ] Add a description and topics to the GitHub repository.
- [ ] Publish the `v0.1.0-beta.1` prerelease as described in the [release plan](docs/release-plan.md).

## After the beta

- [ ] Build and test the Mac app in CI.
- [ ] Offer a Mac app to download. This needs a Developer ID, notarization and an updater that works without a checkout.
- [ ] Test VoiceOver, and dictation with a real microphone on macOS.
- [ ] Windows: try the Linux build under WSL and write the steps down.
- [ ] Windows (native, later): check that the engine builds and passes its tests with Blood's experimental Windows compiler, then plan a WebView2 host.
