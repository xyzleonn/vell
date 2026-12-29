---
name: blood-coding
description: Idiomatic Blood 0.0.26 programming, ownership/borrowing rules, error handling, FFI design, and toolchain verification (blood check, lint, test, build, map, profile). Use for any normal coding task in a Blood project.
---

# Blood 0.0.26 Coding Guide

Follow these idioms, traps, and verification rules whenever writing, refactoring, or debugging `.blood` files.

## Core Language Idioms & Traps
- **Strings**: `str` has NO `+` operator. Concatenate with string interpolation (`"$a$b"` or `"${a}_${b}"`) or build incrementally with `let out = ""; out.push(part); move out`. Write `$$` for a literal `$`. Never escape quotes inside `${...}` interpolations — bind a local variable first.
- **Strict numeric types & underflow**: `5.0` (`f64`) and `5` (`u64`/`i64`) never mix implicitly; convert with `.to_f64()`, `.to_i64()`, `.round().to_u64()`. Unsigned counts (`u64`) cannot go below `0` (`index - 5` fails at `0` — convert `.to_f64()` first). Bare numeric literals have no methods (`let a: f64 = 0.86; a.asin()`).
- **Explicit types on collections**: Annotate list literals (`let rows: Vec<str> = []`) and numeric variables interpolated directly into templates.
- **Pattern matching & Options**: Write `if expr is .Some(x) { ... }` (not `if let`), or `expr ?? fallback`. Pattern bindings in `is` are read-only copies; bind `let owned = x` before mutating.
- **Mutable iteration & search loops**: Use `for item in mut xs { ... }` to mutate in place. Prefer `for ... else` over manual boolean flags (`let found = for x in xs { if cond { break true } } else { false }`).
- **Ownership & parameters**: Text and structs move on assignment/collection push; use `.clone()` to keep a copy or declare `move param: T`. Group 4+ consecutive `str` parameters into a named struct to keep `blood lint` at 0 findings.
- **Effects (`needs`) & error handling**: Every caller of a service-using function must declare `needs { ... }` (and drop unused ones to avoid `unused_needs`). Never swallow failures in an empty `catch` arm (`empty_catch_swallow`) — propagate with `?`, return a fallback, or report explicitly.
- **Namespace hygiene**: When multiple files share one namespace, prefix private helpers by module (`lottie_...`, `look_...`, `acp_...`) to prevent symbol collisions.
- **JSON & Structs**: Annotate persisted structs with `@derive(std.Json)` and default every new field for backward compatibility.

## Design, Failures & Tests
Adapted from [blood-patterns](https://github.com/juanpalopez/blood-patterns) (MIT). The names are in the 0.0.26 `std`; the compiler and `blood guide` win over this list.
- **Pure core**: Keep parsing and rules in functions without `needs`. Prefer one enum with data over several booleans that must agree.
- **Narrow `catch`**: Name the error variants you handle and pass the rest on with `_ => ?`. Turn an outside error into your own where it enters.
- **Outside input** (agent output, web requests, files, terminal data): check size, count, and depth before allocating or recursing, and give each limit a name. Indexing and integer arithmetic trap, so use `get_view` and checked or saturating operations. Use `std.SecureMap` when an outsider picks the keys.
- **Cleanup**: Leave early with `let .Some(x) = value else { ... }`. Write `defer` right after acquiring and `errdefer` for cleanup after a failure.
- **Saving**: Write a temporary file and rename it over the old one, as `model.blood` does for the workspace state.
- **Concurrency**: Use `par_map` for independent work and `scope(max_concurrency = N)` with a literal `N` for mixed tasks.
- **Tests**: Use `std.sys.MemFs`, `Clock.Fixed`, `std.tasks.SimClock`, and `Stdio.Capture` instead of the real machine. Make one step of a fake fail and assert what is left behind. Give parsers and state machines a seeded property test.

## Performance Best Practices
- Guard a proven hot path with `@budget(max_heap_allocs: 0)` on a private test wrapper, not on the hot function.
- **Measure, don't guess**: Report CPU time, peak memory, and wall time across multiple runs (`blood profile`, `blood bench`).
- Avoid redundant syscalls: resolve paths (`realpath` / `lstat`) once and pass the resolved path to helpers.
- Prefer zero-allocation byte scanning (`s.byte(i)`) for case-insensitive search/filtering over allocating lowercased copies.
- Keep C FFI thin (OS/GPU/toolkit bindings only); put state, parsing, search, diffs, and routing in compiled Blood.

## Required Verification Loop
Run in order after edits (and check `blood guide` / `blood guide std` if unsure of an API):
1. `blood check` — types, borrows, and effects.
2. `blood lint` — target `0 lint findings`.
3. `blood test` (with `BLOOD_CC="$PWD/gtk-cc"` if linking GTK/C FFI) — place unit tests in `*_tests.blood`.
4. `blood build` (or `./build.sh`) — verify release binary compilation.
5. Use `blood map --outline` and `blood show <sym> --sig` for fast symbol inspection.
