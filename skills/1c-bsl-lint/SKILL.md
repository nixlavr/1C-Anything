---
name: 1c-bsl-lint
description: Lint and format 1C (BSL) code with BSL Language Server — install it from the official GitHub release, check modules after changes, explain findings with the 1C standards. Use after writing or changing .bsl code, when reviewing 1C code, or when asked to "проверь код линтером", "BSL LS", "bsl-language-server".
---

# BSL Language Server as a linter

[BSL Language Server](https://github.com/1c-syntax/bsl-language-server) (1c-syntax, LGPL-3.0) checks 1C code
with 150+ diagnostics: errors, standard violations, complexity, dead code. Its findings are linked to the
1C development standards (skill `1c-standards`).

## Install (once per machine)

`bsl_status` shows whether it is installed. If not, run `bsl_install` (`1ca bsl install`):
- downloads the latest stable release from GitHub (about 170 MB), the build with its own Java runtime, so no
  Java is needed;
- checks the archive against the sha256 that GitHub publishes for it, and refuses an archive without one;
- installs into the user cache (`~/.cache/1c-anything/bsl-ls/<version>`); `version` pins a release,
  `prerelease: true` takes release candidates.

Tell the user before the first install: it downloads third-party software from GitHub. Set `BSL_LS_PATH` to use
a copy installed elsewhere (an executable or a `.jar` run with `java -jar`).

## Lint

`bsl_lint` with `path`: an XML dump of a configuration / extension / external processor, or one `.bsl`
file. CLI: `1ca bsl lint <path> [--files ...] [--min-severity Warning]`.

- Lint the **whole source tree** and narrow the report with `files` to the modules you changed. Some checks
  need the metadata around the module (Configuration.xml, forms, common modules) to avoid false positives.
- `minSeverity: "Warning"` hides `Information` / `Hint` noise. `maxDiagnostics` limits the list (default 200);
  `bySeverity` and `byCode` always count everything.
- Every diagnostic has `file`, `line`, `column` (1-based), `severity`, `code`, `message`; `standards` lists the
  clauses it checks (`std456:6`). Read them with `standards_get` before you fix anything non-obvious.
- A `.bsl-language-server.json` next to the sources or above them is applied (language, enabled diagnostics and
  their parameters). The project's own settings take precedence over yours.
- A large configuration takes minutes and several GB of memory. Use a timeout that fits (`timeoutMs`).

## After changing code

1. `bsl_lint` with `files` set to the changed modules.
2. Fix every `Error`. Fix the `Warning`s **in code you wrote or changed**. Leave findings in untouched code
   alone and mention them, unless the task is to clean them up.
3. Run it again until your changes are clean. In the report, list what you fixed and the findings you left,
   with their reasons (false positive, platform limitation, outside the task).

Complexity diagnostics (`CognitiveComplexity`, `CyclomaticComplexity`) on old methods are a reason to mention,
not to refactor uninvited.

## Format

`bsl_format` (`1ca bsl format <path>`) rewrites files in place: indentation, keyword case. Run it only on
files you own in this task, not on a vendor configuration or a whole repository: a mass reformat makes diffs and
vendor updates unreadable. Check `git diff` afterwards.

Formatting needs BSL LS 1.1.0-rc.7 or newer: in 1.0.x it fails without changing files, and `bsl_format`
reports that. Until 1.1.0 is released as stable, ask the user before installing a release candidate
(`bsl_install` with `prerelease: true`). Once installed, the newest version is used for linting too.
