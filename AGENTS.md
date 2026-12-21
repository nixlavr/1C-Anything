# 1C-Anything Development Guidelines

- Language: TypeScript (ESM, NodeNext, Node >=22).
- Architecture: inward dependencies `domain` → `providers` → `application` / `contracts` → `server` / `cli`.
- Every tool must be defined in `src/contracts/registry.ts` with a Zod schema, explicit `readOnly`/`destructive` hints, and return `Result<T, ToolError>` wrapped in `ToolEnvelope`.
- Keep `revence/` ignored (local upstream references only — never commit).
- Always run `npm run typecheck && npm run build && npm run test:src` before committing changes.
- Preserve UTF-8 BOM + CRLF when emitting 1C XML source files (`write1CXmlFile`).
- Redact passwords in command logs and config inspection output.
