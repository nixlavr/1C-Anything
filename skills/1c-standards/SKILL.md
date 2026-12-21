---
name: 1c-standards
description: Search 1C development standards and ACC/EDT/BSLLS diagnostics locally using the embedded v8std knowledge base.
---

# 1C Standards & Diagnostics Skill

Offline-first search index embedded from `v8std` (`data/standards/acc-diagnostics.json` and `data/standards/diagnostic-sources.json`).

## Tools
- `standards_search` — search by keyword, rule text, ACC code, EDT code, or BSLLS rule id (with optional `severity`, `family`, `limit`).
- `standards_get_diagnostic` — look up an exact ACC, EDT, or BSLLS diagnostic code.
- `standards_sources` — show catalog metadata, versions, counts, and online MCP fallback (`https://ai.v8std.ru/mcp`).

## Usage
Always check relevant standards before modifying queries, roles/RLS, extensions, or form handlers, and attach diagnostic codes/recommendations when reviewing code.
