---
name: 1c-development
description: Create, inspect, validate, build, and deploy 1C configurations (CF), extensions (CFE), external data processors/reports (EPF/ERF), metadata objects, managed forms, roles, SKD, and subsystems.
---

# 1C Development Skill

## XML Inspection & Validation (no 1C platform required)
- `cf_info` / `cf_init` / `cf_validate` — root `Configuration.xml`
- `cfe_init` / `cfe_scan` — extensions and `&Перед`/`&После`/`&Вместо`/`&ИзменениеИКонтроль` interceptors
- `epf_init` / `erf_init` / `epf_validate` — external data processors and reports
- `meta_types` / `meta_info` / `meta_validate` — all 44 metadata object types
- `form_info` / `form_validate` — managed `Form.xml` elements, commands, events, and `Module.bsl` handler cross-check
- `role_info` — `Rights.xml` permissions and RLS flags
- `skd_info` — `DataCompositionSchema` datasets, queries, parameters, variants
- `subsystem_info` — subsystem content and child subsystems

## Infobase & Build Operations (uses `1cv8`)
- `db_list`, `db_create`, `db_dump_cf`, `db_load_cf`, `db_dump_xml`, `db_load_xml`
- `db_dump_dt`, `db_load_dt`, `db_update`, `db_syntax_check`, `db_run`
- Extensions in the base: `db_ext_list`, `db_ext_check`, `db_ext_delete`
- `.cf` / `.cfe` / `.dt`, backups before loads and safety rules: skill `1c-cf-cfe-dt`
- `epf_build`, `epf_dump`

## Code standards
Every module, query, form or metadata change follows the 1C development standards: see the `1c-standards` skill (`RULES.md` for the key rules, `standards_search` / `standards_get` for the rest). Lint changed modules with `bsl_lint` (skill `1c-bsl-lint`).

## Reference Specifications
See `docs/specs/` for exact 1C XML format specs (`1c-configuration-spec.md`, `1c-form-spec.md`, `1c-extension-spec.md`, `1c-dcs-spec.md`, `1c-role-spec.md`, `build-spec.md`).
