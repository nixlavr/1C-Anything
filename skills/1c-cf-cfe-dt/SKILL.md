---
name: 1c-cf-cfe-dt
description: Work with 1C configuration files and infobases — dump and load .cf (configuration), .cfe (extension), .dt (whole infobase) and XML sources, manage extensions in an infobase (list, check, delete), back up before overwriting. Use for "выгрузи/загрузи конфигурацию", "сделай бэкап базы", "загрузи dt", "поставь/удали расширение", "проверь расширение".
---

# Configuration, extension and infobase files

| Format | What it holds | Dump | Load |
| --- | --- | --- | --- |
| `.cf` | Configuration only, no data | `db_dump_cf` | `db_load_cf` → `db_update` |
| `.cfe` | One extension | `db_dump_cf` + `extension` | `db_load_cf` + `extension`, `updateDb: true` |
| XML sources | Configuration or extension as files: git, review, editing | `db_dump_xml` (+ `extension`) | `db_load_xml` (+ `extension`, `partial`), then `db_update` |
| `.dt` | Whole infobase: configuration **and data** | `db_dump_dt` | `db_load_dt` (replaces everything; no `db_update` after it) |

Extensions in the infobase: `db_ext_list`, `db_ext_check` (can it be applied + syntax of its modules),
`db_ext_delete`. Create extension sources with `cfe_init`; look into them with `cfe_scan`.

## Choosing the infobase

Pass `dbId` (id or alias from `.v8-project.json`) or `ibConnection` (`/F/path/to/ib`, `/Sserver\ref`) with
`user` / `password` (`secret://env/VAR` keeps the password out of the conversation). Without either, the
default database of `.v8-project.json` is used. Name the base in every report: loading into the wrong one is
the worst mistake here.

## Safety rules

- **Loads overwrite.** `db_load_cf`, `db_load_xml` and `db_load_dt` replace what is in the infobase. Pass
  `backupTo` to save the current state first: a `.cf`, or `.cfe` for an extension (skipped with a reason if the
  extension isn't there yet), or a `.dt` for `db_load_dt`. If the backup fails, nothing is loaded.
- **`.dt` replaces configuration and data.** Before `db_load_dt`, tell the user which base will be replaced
  and get an explicit yes. Back up with `backupTo` unless the user says the data is disposable. To create a
  *new* base from a `.dt`, use `db_create` with `useTemplate`, not a load into an existing base.
- **Typical configurations under vendor support**: don't load a modified `.cf` over them. Change them through an
  extension.
- **Deleting an extension** loses its code in the base. Dump it first (`db_dump_cf` + `extension`) unless its
  sources are in git.
- `.dt` and `.cf` files contain the client's configuration and data: keep them out of git and out of public
  places.
- 1C needs exclusive access for most of these operations. If the base is busy, say so; don't kill other
  people's sessions. For blocked session start there is `unlockCode` in `db_load_dt`.

## Workflows

**Develop an extension from sources**
1. `cfe_init` (new extension) or `db_dump_xml` + `extension` (existing one). Before you edit, analyse
   the impact of every interceptor or handler that changes an existing mechanism (`RULES.md`, «Изменение
   существующих механизмов»). If it changes the vendor configuration's behaviour beyond the task, warn the
   user and wait for approval. Then edit the XML/BSL sources.
2. `bsl_lint` on the sources (skill `1c-bsl-lint`), fix the findings that matter.
3. `db_load_xml` + `extension`, `updateDb: true`, `backupTo: ".../ext-before.cfe"`.
4. `db_ext_check` with the extension name: both `apply` and `modules` must pass.
5. Test it in the UI (`tc_run_feature`, `va_run_feature` or `web_*`).

**Ship an extension as a file**: `db_dump_cf` + `extension` → `.cfe`. Install it into another base with
`db_load_cf` + `extension` + `updateDb: true`, then `db_ext_check`.

**Back up and restore a base**: `db_dump_dt` → `.dt`. To roll back, run `db_load_dt` with
`backupTo` (after the user agrees).

**Move configuration changes**: `db_dump_cf` → `db_load_cf` (+ `backupTo`) → `db_update` → `db_syntax_check`.
XML sources (`db_dump_xml` / `db_load_xml`) are better when the change must be reviewed.

## Reading the results

- Platform tools return `exitCode` and the 1C log (`logOutput`). `exitCode` other than 0 means the operation
  failed, even when `ok` is true; read the log and report it.
- `db_ext_check`: `apply` fails if the extension doesn't fit the current configuration (for example, `&Вместо`
  on a method that no longer exists), even when 1C returns exit code 0, because any log line counts as a refusal.
  `modules` lists syntax errors per context (`ThinClient`, `Server`, add `WebClient` / `ExternalConnection` if
  the code runs there).
- `db_ext_delete` re-reads the extension list after deleting and fails if the extension is still there.

## Limits

- Extension properties (safe mode, active, unsafe action protection) are set in Конфигуратор → Конфигурация →
  Расширения конфигурации, or with the platform's `ibcmd` (`infobase config extension update`). These tools
  don't change them. An extension loaded for the first time starts in **safe mode**: some code (files,
  external components) won't work there until the owner turns safe mode off.
- Loading `.dt` into a server (client-server) base also needs rights on the 1C server cluster.
