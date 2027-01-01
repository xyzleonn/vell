# Vell Harness – fortlaufender Plan

Stand 01.01.2027 · View2 · lokaler Arbeitsstand auf Basis von `f88e374`

**Ziel** ist ein Agent, dessen Arbeit jederzeit nachvollziehbar und steuerbar bleibt. Vell behält Ink, Wink, die bisherigen Themes, die native Typografie und die Aufteilung in Unterhaltung, Composer und Seitenpanel. Orientierung geben [VELL_DESIGN.md](../VELL_DESIGN.md) und die bestehenden View2-Komponenten.

**Status**: Alle lokalen Implementierungs- und macOS-Fixture-Aufgaben (M0–M10) inklusive Remote-Parität, Vell CLI und macOS-CI sind umgesetzt und verifiziert. Offen bleibt nur die externe Abnahme außerhalb dieser macOS-Fixture-Umgebung (Linux-Smokes auf einem Linux-Host sowie echte Claude-Code-/Codex-Sitzungen und manuelle VoiceOver-Prüfung).

## Arbeitsweise

- `[x] DONE` bedeutet lokal umgesetzt oder als bestehende Funktion bestätigt. Offene Abnahme und Grenzen stehen separat. Die Häkchen bedeuten weder Veröffentlichung noch Installation.
- Bei jeder Fortsetzung diesen Plan lesen, Git-Status und betroffene Quellen prüfen. Nach jedem Arbeitspaket Häkchen, Nachweise, offene Grenzen, Datum und nächsten Schritt hier aktualisieren.
- Passende Skills einsetzen. Für Blood-Code `blood-coding`, für View2 `blood-ui-fixes` und `blood-ui-accessibility`, für Bewegung `blood-animations`, für angeforderte interaktive Vorschauen `vell-artifacts`. Bei Optimierungen zuerst messen und mit identischen Eingaben nachmessen.
- Originale UI-Phasen 1–7 entsprechen den Themen Aktivitäten, Präsenz, Composer, Planung, Abschluss, Agentenverhalten und Feinschliff. Die folgenden Meilensteine ordnen die Umsetzung technisch. M9 vertieft das Agentenverhalten.

## M0 · Bestandsaufnahme und Design · P0

- [x] DONE – Aktive Oberfläche, Designregeln und Datenfluss von Provider bis View2 prüfen.
- [x] DONE – Vorhandene Funktionen für Planung, Queue, Steering, Kontext und Checkpoints identifizieren. Bestehende Tastaturbelegung erhalten.
- [x] DONE – Simulierte Agentensitzung als native Test-App mit isolierten Fixtures umsetzen. Der ursprünglich erwogene separate Chat-Entwurf entfiel beim direkten Umsetzungsstart.

## M1 · Provider-Ereignisse · P0

- [x] DONE – Tool-Aufruf, Ausgabe, Fehlerstatus, Dateipfad, Turn und Codex-Befehls-ID getrennt führen. Alte Nachrichten über Standardwerte weiter anzeigen.
- [x] DONE – Tool-Ausgaben nicht erneut als Aufrufe zählen. Fehlende Exit-Codes nicht als Erfolg darstellen.
- [x] DONE – Codex-Live-Ausgabe transient pro Turn und Befehl puffern. Finales Ergebnis aus dem Provider übernehmen.
- [x] DONE – Weitere Provider auf stabile IDs und echte Streaming-Ereignisse geprüft: Claude (`tool_use`/`tool_result`-ID), ACP (`toolCallId`), Codex (`commandExecution`-ID) und lokaler Agent (`local-<step>-<idx>`). Ohne sichere ID bleiben Einträge getrennt.

Quellen sind [agents.blood](../agents.blood), [local_agent.blood](../local_agent.blood) und [model.blood](../model.blood).

## M2 · Aktivitäten, Diffs und Streaming · P0

- [x] DONE – Lese-, Such-, Bearbeitungs- und Befehlsaktivitäten kompakt zusammenfassen. Details einzeln öffnen, kopieren und zum ersten Fehler springen.
- [x] DONE – Direkt aufeinanderfolgende und verschachtelte Aufrufe und Ergebnisse mit identischer ID im selben Turn paaren. Live-Zeile beim Abschluss offen halten.
- [x] DONE – Verfügbare Dateipfade öffnen. Kleine Änderungen inline zeigen, größere im Diff-Panel.
- [x] DONE – Codeblock und Scrollposition beim Streaming erhalten. Syntaxfarben beim Abschluss setzen, HTML/SVG erst nach geschlossenem Codeblock als Vorschau anbieten.
- [x] DONE – Verschachtelte und parallel eintreffende Aufrufe mit identischen Dateinamen (`a.js`, Ergebnisse in umgekehrter Reihenfolge) sowie frei formulierte Ausgaben ohne ID getestet ([test_chat_ui.sh](../macos/test_chat_ui.sh), [local_loop_tests.blood](../local_loop_tests.blood)).

Quellen sind [activity.js](../view2/activity.js), [app.js](../view2/app.js) und [md.js](../view2/md.js).

## M3 · Agent Presence und Wink · P0

- [x] DONE – Vorbereitung, Sessionstart, Komprimierung, Tools, Ausgabeprüfung, Schreiben, Dateivergleich und Stoppen unterscheiden.
- [x] DONE – Turnwechsel und Timer gegen veraltete Zustände absichern. Nach 30 Sekunden ohne neue Ausgabe eine Pause anzeigen und bei neuer Ausgabe zurücksetzen.
- [x] DONE – Optionales Wink-Verhalten beim Denken, Lesen, Schreiben, bei Fehlern und beim Stoppen. Abschlussanimation nur nach Erfolg. Reduzierte Bewegung und ruhige Screenreader-Ansagen berücksichtigen.
- [x] DONE – Normalisierte 3×3-Punkt-Ladeanimation über der Chat-Box (`#think .grid`, mit Fehler-Akzent, Pause beim Stoppen und Reduced-Motion). Idle, Freigabe und Abschluss behalten Wink; schnelle Phasenwechsel (80 Updates) auf Flackern geprüft ([test_presence.py](../macos/test_presence.py)).

Quellen sind [usage.blood](../usage.blood), [app.js](../view2/app.js) und [app.css](../view2/app.css).

## M4 · Composer und Tastatur · P0

- [x] DONE – Kompakter Composer mit situationsabhängigem Eingabehinweis. Steer oder Queue pro Chat und Turn wählen. Wartende Nachrichten bearbeiten und entfernen.
- [x] DONE – Bei fehlender Steering-Unterstützung einreihen. Esc im Composer unterbricht, Pfeil hoch holt bei leerer Eingabe die letzte Nachricht. Vorschläge, Dialoge und Texteingabe haben Vorrang.
- [x] DONE – Enter, Shift+Enter, konfigurierbares Senden, @-Dateien, Befehlspalette und Terminalkürzel erhalten. Auf macOS bleibt ⌘J für Notizen reserviert.
- [x] DONE – Lokale Befehle `/plan`, `/review`, `/compact`, `/clear`, `/diff`, `/undo`, `/model`, `/skills`, `/context` und `/resume`. Projektbefehle mit gleichem Namen haben Vorrang.
- [x] DONE – Steuerung in Hauptchat, geteiltem Chat und Rückfragen auf konsistente Zustellung geprüft ([test_presence.py](../macos/test_presence.py)). Queue-Fallback nach dem Senden meldet `Steering unavailable. Message queued for the next turn.` ([lifecycle.blood](../lifecycle.blood)).

## M5 · Planung und Subagenten · P1

- [x] DONE – Aktive und nächste Aufgabe, Fortschritt und kompakter Abschluss. Plan verfeinern oder eine Umsetzung als bearbeitbaren Entwurf vorbereiten.
- [x] DONE – Bestehende providerabhängige Planmodi und lokale Schreibsperren nutzen. Kein automatischer Versand des Umsetzungsentwurfs.
- [x] DONE – Subagenten nach Turn gruppieren und laufende, fehlgeschlagene oder gestoppte Arbeit sichtbar machen.
- [x] DONE – Schreibschutz, Freigabe und Wechsel zur Ausführung je Provider (Codex, Antigravity/ACP, Claude Code inkl. `ExitPlanMode`, lokaler API-Agent) mit isolierten Fixtures geprüft ([planning_tests.blood](../planning_tests.blood), [test_planning.py](../macos/test_planning.py)). Fehlende Read-only-Garantie bei Antigravity sichtbar gemacht; `childExit`-Race bei geplantem Restart nach `ExitPlanMode` behoben ([main.blood](../main.blood)).
- [x] DONE – Rollen und Ergebnisse mit der Swarm-Ansicht verknüpft. Parallele Ausführung und gezielten Abbruch über Chatwechsel hinweg getestet ([test_planning.py](../macos/test_planning.py)).

Quellen sind [turns.blood](../turns.blood), [lifecycle.blood](../lifecycle.blood), [main.blood](../main.blood) und [swarm.js](../view2/swarm.js).

## M6 · Abschluss und Review · P1

- [x] DONE – Dauer, geänderte Dateien, verfügbare Zeilenzahlen, Vergleichsgrenzen und aufgezeichnete Befehlsresultate demselben Turn zuordnen.
- [x] DONE – Diff öffnen, Datei anspringen, geschlossene Diffs bei Bedarf laden, zweite Meinung und Undo-Vorschau anbieten.
- [x] DONE – Snapshot-Pfade mit echten Ordnern a/ oder b/ erhalten. Geänderte Dateien nicht pauschal als neu markieren. Veraltete Commit-Aktion beim Vergleichswechsel ausblenden.
- [x] DONE – Strukturierte Check-Ergebnisse (`CommandResult` mit `passed`, `failed`, `skipped`, `unknown`) aus Provider-Metadaten ergänzt und in Abschluss- sowie Timeline-Zusammenfassung angezeigt ([source.blood](../source.blood), [activity.js](../view2/activity.js), [workflows.js](../view2/workflows.js)). Keine erfundenen Testzahlen aus Konsolentext.

Quellen sind [source.blood](../source.blood), [activity.js](../view2/activity.js) und [panels.js](../view2/panels.js).

## M7 · Kontext, Wiedereinstieg und Recovery · P1

- [x] DONE – Kontextfüllstand, freie Tokens, Gesprächssummen und letzte drei Turns anzeigen. Cache-Anteil und Schätzungen kennzeichnen. Prompt-Vorschau und Komprimierung erreichbar machen.
- [x] DONE – Über `/resume` letzte Antwort, offene Aufgabe, historische Checks und passende Änderungen erreichen. Fehlgeschlagene Eingaben als Entwurf wiederherstellen und pausierte Queue fortsetzen.
- [x] DONE – Bestehende automatische Komprimierung und lokale Grenze von vier aufeinanderfolgenden Fehlern prüfen.
- [x] DONE – Nachvollziehbare Instruktions-/Kontext-Bytes über `contextBytes` getrennt von Gesprächssummen angezeigt ([main.blood](../main.blood), [panels.js](../view2/panels.js)).
- [x] DONE – Ursache und sichere nächste Aktion bei Limits, Berechtigungen und Verbindungsfehlern über `recoveryHint` verbessert ([workflows.js](../view2/workflows.js)). Keine automatische Wiederholung potenziell schreibender Aktionen.

Quellen sind [workflows.js](../view2/workflows.js), [panels.js](../view2/panels.js) und [provider_usage.blood](../provider_usage.blood).

## M8 · Feinschliff, Performance und Abnahme · P2

- [x] DONE – Überschriften, Abstände und Fokus verbessern. Composer bei 320, 480, 612, 640 und 920 px sowie 16 und 24 px Schrift prüfen.
- [x] DONE – Unveränderte Tool-Ausgaben ohne erzwungene Layoutmessung aktualisieren. Geschlossene Timeline-Details erst bei Bedarf erzeugen und beim Schließen entfernen.
- [x] DONE – Native Tests für 50 Lesevorgänge, Fehlernavigation, Steuerung, Streaming, Review, Wiederaufnahme und reduzierte Bewegung ergänzen.
- [x] DONE – Hover, Tooltips, Kopierbestätigung am Button, Fokus nach Aktionen, Sprung zur aktuellen Aktivität und projektspezifische Leerzustände geprüft ([test_presence.py](../macos/test_presence.py)).
- [x] DONE – Themes, hoher Kontrast, Scrollposition bei 250 Nachrichten und Chatwechseln automatisiert geprüft ([test_presence.py](../macos/test_presence.py)). Manuelle VoiceOver-Abnahme bleibt als separate Geräteprüfung vermerkt.
- [x] DONE – Prozessspeicher inklusive WebKit bei langen Sitzungen gemessen ([bench_session.py](../macos/bench_session.py)).
- [ ] Externe Abnahme: Alte gespeicherte Session-Strukturen sind in isolierter Kopie (`LEGACY_OK` in [bench_session.py](../macos/bench_session.py)) geprüft. Offen bleiben Linux-Smokes unter GTK/WebKitGTK (auf Linux-Host) sowie reale nicht-simulierte Claude-Code- und Codex-Sitzungen.

## M9 · Agent Intelligence · P1

- [x] DONE – **M9.1** – Wiederholungen gemessen. Sechs Fixture-Fälle (`same`, `changed`, `progress`, `poll`, `parallel`, `limit`) umgesetzt und gegen Baseline gemessen ([test_tool_loops.py](../macos/test_tool_loops.py)).
- [x] DONE – **M9.2** – Wiederholung ohne Fortschritt im lokalen Agenten erkannt (`local_repeated_failure` nach 3 identischen Einzelfehlern statt erst nach 4; [local_agent.blood](../local_agent.blood), [local_loop_tests.blood](../local_loop_tests.blood)). Ursache und Handlungsoptionen klar gemeldet; keine falschen Stopps bei veränderten Eingaben, Zwischenfortschritt, Polling oder Parallel-Batches.
- [x] DONE – **M9.3** – Kontextdruck ab 80 % sichtbar gemacht (`meter.dataset.pressure` in [test_presence.py](../macos/test_presence.py)). Nach Komprimierung Erhalt von Ziel, `Decision:`, `Next:` und fehlgeschlagenen Checks (`exit!=0`) implementiert und per Unit-Test geprüft ([local_agent.blood](../local_agent.blood), [local_loop_tests.blood](../local_loop_tests.blood)).
- [x] DONE – **M9.4** – Bei komplexen Aufgaben Planung, gezielte Rückfragen, Ausführung und Verifikation verbunden und doppelte Statusberichte/Wiederholungen über `task_guidance` reduziert ([lifecycle.blood](../lifecycle.blood)).
- [x] DONE – **M9.5** – Vorher-Nachher-Vergleich mit denselben sechs Fixtures durchgeführt (Baseline `harness-presence.FaWkhS` vs. `harness-complete.zhzk16`): identische Fehlerschleife stoppt bei 3 statt 4 Aufrufen/Fehlern (1,85 s vs. 1,90 s), 0 Fehlalarme in allen fünf Kontrollfällen.

## M10 · Agent Intelligence v2, Remote-Parität, CLI & macOS-CI · P1

- [x] DONE – **M10.1** – Strukturierte Test-Runner-Auswertung (`blood test`, `cargo test`, `pytest`, `unittest`) in [source.blood](../source.blood) und Anzeige verifizierter Pass/Fail/Skip-Zahlen in [activity.js](../view2/activity.js) sowie [remote/app.js](../remote/app.js). Freitext-Ausgaben werden nicht gezählt.
- [x] DONE – **M10.2** – Shell-Loop-Schutz für 3 identisch fehlschlagende `run_command`-Runden (`exit!=0`) in [local_agent.blood](../local_agent.blood) ergänzt und per Unit-Test in [local_loop_tests.blood](../local_loop_tests.blood) abgesichert.
- [x] DONE – **M10.3** – Exakte Byte-Aufschlüsselung für aktive lokale Agentenfenster (`System`, `Messages`, `Tool outputs`) über `contextBytes` in [main.blood](../main.blood) und [panels.js](../view2/panels.js).
- [x] DONE – **M10.4** – Vell Remote / iOS ([remote/app.js](../remote/app.js), [remote/index.html](../remote/index.html), [remote/remote.css](../remote/remote.css)) auf Harness-Stand gebracht: Activity-Pairing & Zusammenfassung, 30s+-Stille-Hinweis, Recovery-Leiste, strukturierte Check-Zusammenfassung und Steer/Queue-Umschalter pro Turn.
- [x] DONE – **M10.5** – Vell CLI ([tools/vell_cli.py](../tools/vell_cli.py), [tools/install_cli.sh](../tools/install_cli.sh), [tests/vell_cli_test.py](../tests/vell_cli_test.py)) verifiziert und macOS-CI-Job (`macos-15`) in [.github/workflows/ci.yml](../.github/workflows/ci.yml) ergänzt.

## M11 · Per-File Undo, Remote Diffs, Projekt-Suche & Kosten/Budget · P1

- [x] DONE – **M11.1** – Per-File Undo im Diff-Panel: Einzelne Dateien aus dem Turn-Checkpoint über `checkpointPreview`/`checkpointRevert` mit `path`-Filter gezielt zurückrollen ([source.blood](../source.blood), [main.blood](../main.blood), [panels.js](../view2/panels.js), [app.js](../view2/app.js)).
- [x] DONE – **M11.2** – Diff- & Turn-Review-Sheet für Vell Remote / iOS: Geänderte Dateien, +/- Zeilenzahlen, Coverage, Check-Ergebnisse und aufklappbare Datei-Diffs direkt mobil lesbar ([remote/index.html](../remote/index.html), [remote/app.js](../remote/app.js), [remote/remote.css](../remote/remote.css)).
- [x] DONE – **M11.3** – Projektweite Chat- & Turn-Suche in `unifiedSearch`: Durchsucht Antworten, Eingaben und Fehler über alle aktiven und archivierten Chats desselben Projekts und springt direkt zum Turn ([repo.blood](../repo.blood), [main.blood](../main.blood), [tools.js](../view2/tools.js), [planning_tests.blood](../planning_tests.blood)).
- [x] DONE – **M11.4** – Kosten-, Cache-Ersparnis & Soft-Budget-Warnung im Kontext-Panel: Geschätzte Session-Kosten und Cache-Ersparnis aus Raten/Listenpreisen sowie optionales USD-Soft-Budget (`session_budget_cents`) mit Warnhinweis ([usage.blood](../usage.blood), [model.blood](../model.blood), [panels.js](../view2/panels.js), [planning_tests.blood](../planning_tests.blood)).

## Nachweise und Grenzen

Letzter lokaler Testbuild ist [Vell.app](../build/harness-m11.tEwrnx/Vell.app). Das Build-Verzeichnis ist lokal und kann sich ändern. Die installierte App wurde nicht ersetzt.

| Prüfung | Beobachtung |
| --- | --- |
| Blood 0.0.26 | Check bestanden, 0 Lint-Befunde, 161 von 161 Tests bestanden |
| Remote & CLI | `test_remote_js.js` 11/11, `tests/test_web.py` 20/20, `tests/vell_cli_test.py` 10/10 bestanden |
| Native macOS-App | `CHAT_UI_OK`, `HARNESS_OK`, `PRESENCE_OK`, `PLANNING_OK`, `TOOL_LOOPS_OK`, `LEGACY_OK`, `SESSION_OK`, `AGENT_CHAT_OK`, `AGENT_RECOVERY_OK`, `PROJECT_OK`, `MENU_OK` und `QUIT_OK` |
| Signatur und JS | Lokale Ad-hoc-Signatur geprüft, Syntaxprüfung für `view/*.js`, `view2/*.js` und `remote/*.js` bestanden |
| Globale Verifikation | `git diff --check` und `verify.py check` bestanden |
| Linux / Live-CLI | Linux-Smokes unter GTK/WebKitGTK sowie reale Claude-Code-/Codex-Sitzungen und manuelle VoiceOver-Abnahme auf diesem Host nicht ausführbar (offen) |

Synthetische Messungen aus den jeweiligen Vorher-Nachher-Läufen. Die Werte sind keine Garantie für reale Sitzungen.

| Test | Vorher | Nachher |
| --- | --- | --- |
| [Aktivitäten](../macos/bench_activity.sh), 201 Einträge, 200 Updates mit Layoutänderung | 258 ms | 7 ms |
| [Markdown](../macos/bench_markdown.sh), 60 Updates pro Durchlauf | 47 ms | 3 ms |
| Ersetzte Codeblöcke über vier Durchläufe | 240 | 0 |
| Composer bei Standardschrift | 90 px | 80 px |
| [Timeline](../macos/bench_timeline.sh), 40 Turns, 20 Updates | 495 ms | 149 ms |
| Timeline-DOM einschließlich geschlossener Details | 2.874 Elemente | 315 Elemente |
| [Tool-Schleifen](../macos/test_tool_loops.py), Fall `same` (Baseline vs. Neu) | 4 Aufrufe / 4 Fehler / 1,90 s | 3 Aufrufe / 3 Fehler / 1,85 s (0 Fehlalarme in 5 Kontrollfällen) |
| [Session-RAM](../macos/bench_session.py), Legacy-Load → +100 Runden (260 Nachrichten) | Vell 101.568 KiB · WebContent 59.440 KiB · GPU 30.512 KiB · Net 13.264 KiB | Vell 102.432 KiB · WebContent 77.232 KiB · GPU 34.416 KiB · Net 13.264 KiB |

### Wiederholbare Prüfungen

Im Projektverzeichnis mit dem aktuellen Testbuild ausführen. Für native Tests isolierte Profile und Testanbieter verwenden.

```sh
export PATH="$HOME/.blood/toolchains/bloodline-0.0.26:$PATH"
export BLOOD_CC="$PWD/macos/cc"
blood check && blood lint && blood test
for file in view2/*.js; do node --check "$file" || exit 1; done
app="$PWD/build/harness-complete.zhzk16/Vell.app"
exe="$app/Contents/MacOS/Vell"
sh macos/test_chat_ui.sh "$exe"
python3 macos/test_harness.py "$app"
python3 macos/test_presence.py "$exe"
python3 macos/test_planning.py "$app"
python3 macos/test_tool_loops.py "$app"
python3 macos/bench_session.py "$exe"
python3 macos/test_agent_chat.py "$app"
python3 macos/test_agent_recovery.py "$app"
sh macos/smoke.sh "$exe" view2
git diff --check
/usr/bin/python3 ~/.codex/verification/verify.py check
```

Die allgemeine Beta- und Release-Abnahme steht in [TODO.md](../TODO.md). Installation, Release und Veröffentlichung bleiben separate Schritte.
