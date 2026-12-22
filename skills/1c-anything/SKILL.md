---
name: 1c-anything
description: Unified AI toolkit for 1C:Enterprise development, XML inspection/scaffolding, infobase operations, live web-client form automation, Vanessa Automation BDD testing, and v8std/ACC/BSLLS standards lookup via MCP or the `1ca` CLI.
---

# 1C-Anything

Unified Node.js MCP server and CLI (`1ca` / `1c-anything`) combining workflows from `cc-1c-skills`, `vanessa-runner`, `vanessa-automation`, and `v8std`.

## When to use

Use `1c-anything` tools whenever working with:
- 1C configurations (CF), extensions (CFE), external data processors (EPF), external reports (ERF)
- 1C XML sources: metadata objects, managed forms, roles, SKD/DCS, subsystems
- 1C infobases: create, dump/load CF/XML/DT, update DB, syntax check, run client
- Live 1C web client interaction: open forms, fill fields, click buttons, read tables, capture screenshots
- Vanessa Automation BDD/TestClient execution and Gherkin `.feature` files
- 1C development standards and ACC/EDT/BSLLS diagnostics

## Standard workflow

1. **Check environment first**: `env_doctor` and `config_info` (or `1ca doctor`).
2. **Inspect before editing**: `cf_info`, `meta_info`, `form_info`, `role_info`, `skd_info`, `cfe_scan`.
3. **Follow the 1C development standards** (skill `1c-standards`): read `RULES.md`, look up the standards for the change (`standards_search` / `standards_get`), and check the code against them before loading it.
4. **Validate XML artifacts**: `xml_validate`, `cf_validate`, `meta_validate`, `form_validate`, `epf_validate`.
4a. **Lint changed modules**: `bsl_lint` with `files` (skill `1c-bsl-lint`; install once with `bsl_install`).
5. **Apply to infobase**: `db_load_xml` / `db_load_cf` (pass `backupTo`) / `epf_build` → `db_update` → `db_syntax_check`; extensions: `db_ext_check`. Formats and safety: skill `1c-cf-cfe-dt`.
6. **Test in live UI**:
   - Web client (Playwright): `web_start` → `web_status` → `web_form_action` / `web_exec` → `web_shot` → `web_stop`.
   - Native TestManager → TestClient, no Vanessa needed (see `1c-testclient`): `tc_run_feature` / `tc_run_scenario`, or `tc_start` → `tc_inspect` → `tc_run_scenario` → `tc_stop`.
   - TestClient / BDD (Vanessa MCP): `va_start` → `va_run_feature` or `va_call_tool` → `va_status` → `va_stop`.

## Evidence discipline

All tool responses use a unified envelope: `{ ok, data | error, evidence: { source, tool, timestamp, durationMs } }`.
Cite actual tool outputs and remediation hints; never guess form element names or infobase state.
