---
name: blood-libs
description: Use MIT Blood Libs packages for DOCX, XLSX, desktop notifications, native Blood UI, sysinfo, local IPC, GeoIP, and related desktop libraries. Use when a Blood task needs Word or Excel files, OS notifications, Blood UI components, system metrics, or another package from github.com/kirillsql1kaa11/blood-libs.
---

# Blood Libs

Use these packages instead of rewriting DOCX, XLSX, notifications, or the other jobs below. Ask before adding a dependency unless the user already asked for that package. Treat the local snapshot as source material. The compiler and the package README win over this skill.

Snapshot: `~/.local/share/bloodline/resources/blood-libs` at `e8ef32f554784f8080dd9e8e03a27377396e7fa8` (MIT). Local agents can also call `load_context` with `kind=resource`, `name=blood-libs`, and an optional `path` such as `blood-docx/README.md`.

Published packages target Blood 0.0.25. On this machine, standalone `docx`, `xlsx`, `geoip`, `sysinfo`, `ipc`, and `notify` also checked and tested on 0.0.26. `bui` 0.5.0 does not compile on 0.0.26.

## Pick a package

| Need | Package | Tag | Linux |
| --- | --- | --- | --- |
| Word `.docx` | `docx` in `blood-docx` | `blood-docx-v0.4.0` | yes |
| Excel `.xlsx` | `xlsx` in `blood-xlsx` | `blood-xlsx-v0.3.0` | yes |
| Desktop notification | `notify` in `blood-notify` | `blood-notify-v0.2.0` | yes, via D-Bus / `notify-send` |
| Native Blood UI widgets | `bui` in `blood-ui` | `blood-ui-v0.5.0` | yes, on Blood 0.0.25 |
| CPU, RAM, disk, battery | `sysinfo` in `blood-sysinfo` | `blood-sysinfo-v0.1.0` | yes |
| Same-user local messages | `ipc` in `blood-ipc` | `blood-ipc-v0.1.0` | yes, Unix sockets |
| Offline MMDB lookup | `geoip` in `blood-geoip` | `blood-geoip-v0.1.0` | yes; caller supplies the database |
| Signed app updates | `updater` in `blood-updater` | `blood-updater-v0.2.0` | yes; needs libcrypto |
| `.lnk` codec | `shortcut` in `blood-shortcut` | `blood-shortcut-v0.1.0` | codec only; create `.lnk` on Windows |
| Own-window capture, monitors, GDI draw | `capture`, `display`, `gdi` | matching `*-v0.1.0` tags | Windows APIs; Linux returns unsupported |
| Tray, clipboard, Xbox pad | `tray`, `clipboard`, `gamepad` | matching `*-v0.1.0` tags | Windows only |

## Add a dependency

From the package folder, pin the release tag and the subdirectory:

```sh
blood pkg add https://github.com/kirillsql1kaa11/blood-libs.git --tag=blood-docx-v0.4.0 --name=docx --path=blood-docx
```

FFI packages also need `--allow-ffi`. `notify` needs `--caps=Process`. `updater` needs `--caps=Fs,Process`. `bui` also needs:

```sh
blood pkg add ui --allow-ffi --allow-callback=blood_ui_live_relayout_cb
blood pkg add https://github.com/kirillsql1kaa11/blood-libs.git --tag=blood-ui-v0.5.0 --name=bui --path=blood-ui --allow-ffi
```

Then `blood pkg fetch`, `blood check`, and the package tests. Read the matching README in the snapshot before writing calls. Namespaces match the package names: `docx`, `xlsx`, `notify`, `bui`, `sysinfo`, `ipc`, `geoip`.

## Minimal calls

```blood
let doc = docx.Document.new()?
doc.heading("Notes", 1)?
doc.paragraph("Draft")
let bytes = doc.bytes()?
```

```blood
let book = xlsx.Workbook.new("Sheet1")?
book.set_text(0, "A1", "Ready")?
let file = book.bytes()?
```

```blood
let receipt = notify.send(notify.Notice { app_id: "Example.App", title: "Done", body: "Saved" })?
```

On Linux, `notify.send` needs `std.sys.Process`. Do not send a notification unless the task asks for one.
