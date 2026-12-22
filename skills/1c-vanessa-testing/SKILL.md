---
name: 1c-vanessa-testing
description: Control live Vanessa Automation sessions over MCP HTTP, run Russian/English Gherkin .feature scenarios, inspect/fill forms via TestClient, and parse/generate .feature files.
---

# 1C Vanessa Automation & BDD Skill

If Vanessa Automation is not installed, or the scenario uses only common form steps, prefer the `1c-testclient` skill (`tc_*` tools).

## Managing Vanessa Automation MCP sessions
1. `va_start` — launches 1C in `/TESTMANAGER` mode with `runMcp;mcpPort=<port>` (requires `client_mcp` extension and `vanessa-automation-single.epf`).
2. `va_status` — checks `isRunning`, `runId`, and `get_test_results`.
3. `va_run_feature` — executes a `.feature` file (or single `scenario` by name) and polls completion.
4. `va_stop` — stops current scenario run.
5. `va_call_tool` — directly invokes any of the 44 live Vanessa MCP tools (see `va_list_tools`), including:
   - `get_form_analysis`, `find_form_elements`, `get_active_form_element`, `get_form_element_data`
   - `execute_form_actions`, `manage_form_elements`, `input_text_to_active_field`
   - `get_table_data`, `get_object_attributes`, `window_management`
   - `get_event_log_manager`, `get_event_log_test_client`
   - `search_for_steps_by_keywords`, `frequently_used_steps`

## Setup that is checked live (Vanessa Automation 1.2.043, client_mcp 0.6.6, 1C 8.3.27)
- Load the extension: `db_load_cf` with `inputPath: client_mcp.cfe`, `extension: "client_mcp"`, `updateDb: true`.
- The extension must not run in safe mode, otherwise `run_scenario` fails with "Установлен безопасный режим". Turning it off is the infobase owner's decision (ask; vanessa-runner: `infobase extensions set-options --safe-mode`).
- The test user needs "Защита от опасных действий" cleared, as for any external data processor.
- Default MCP port is 9874 (`http://127.0.0.1:9874/mcp`).
- Start every scenario with `Дано Я открыл новый сеанс TestClient или подключил уже существующий`.
- Validate a file before running: `va_call_tool` → `check_syntax` (`filePath`). It reports structure problems but not unknown steps; those fail at run time with "Не найдена процедура или функция для выполнения шага".

## Gherkin tooling (no 1C required)
- `gherkin_parse` — parses Russian/English `.feature` files into scenarios, tags, steps, and line numbers.
- `gherkin_generate` — generates valid Vanessa `.feature` content.

## Safety rules
- Never connect TestClient to a different infobase than the manager without explicit user approval.
- Do not confuse the managing `/TESTMANAGER` session with a standalone TestClient sandbox session.
