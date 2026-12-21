---
name: 1c-web-testing
description: Automate the 1C:Enterprise web client via Playwright — open sections/commands/metadata links, fill forms, click buttons, read tables, filter lists, take screenshots, and run regression scripts.
---

# 1C Web Testing Skill

Powered by the unified Playwright engine (`runtime/web-engine/`, auto-detecting system Chromium).

## Interactive session workflow
1. `web_start` with `{ url, session?, user?, password?, headless? }`
2. Poll `web_status` with `{ session? }` until ready
3. Perform actions via `web_form_action`:
   ```json
   {
     "session": "orders",
     "section": "Продажи",
     "command": "Заказы клиентов",
     "click": "Создать",
     "fields": { "Клиент": "Альфа" }
   }
   ```
   Or run full JS snippets via `web_exec` using globals:
   `navigateSection`, `openCommand`, `navigateLink`, `openFile`, `switchTab`, `closeTab`, `getFormState`, `fillFields`, `clickElement`, `selectValue`, `readTable`, `filterList`.
4. Capture evidence with `web_shot`.
5. Clean up with `web_stop`.

## Autonomous one-shot mode
Use `web_run` with `{ url, scriptPath, timeoutMin? }`.

## Reference
See `docs/specs/web-test-guide.md` and `docs/specs/web-spec.md`.
