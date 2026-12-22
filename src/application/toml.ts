// Edits one MCP server in the config.toml of Codex and Grok Build. Only the statements of that server change:
// comments, order and every other setting of the user stay as they are, which a parse-and-print round trip would lose.

export class TomlError extends Error {}

type TomlValue = string | number | boolean | readonly TomlValue[] | { readonly [key: string]: TomlValue };

interface Statement {
  readonly kind: 'table' | 'array-table' | 'pair';
  /** Full path: the table of the statement and its own key. */
  readonly path: readonly string[];
  readonly start: number;
  /** After the line break. */
  readonly end: number;
  /** Number of leading path segments that come from the table header. */
  readonly tableDepth: number;
  readonly value?: TomlValue;
}

const ESCAPES: Readonly<Record<string, string>> = { b: '\b', t: '\t', n: '\n', f: '\f', r: '\r', e: '\u001b', '"': '"', '\\': '\\' };

class Reader {
  pos = 0;
  readonly text: string;
  constructor(text: string) {
    this.text = text;
  }

  fail(what: string): never {
    throw new TomlError(`line ${this.text.slice(0, this.pos).split('\n').length}: ${what}`);
  }
  peek(s: string): boolean {
    return this.text.startsWith(s, this.pos);
  }
  spaces(): void {
    while (this.peek(' ') || this.peek('\t')) this.pos++;
  }
  /** Spaces, line breaks and comments. */
  blank(): void {
    for (;;) {
      this.spaces();
      if (this.peek('#')) while (this.pos < this.text.length && !this.peek('\n')) this.pos++;
      else if (this.peek('\n') || this.peek('\r\n')) this.pos += this.peek('\n') ? 1 : 2;
      else return;
    }
  }
  endOfLine(): void {
    this.spaces();
    if (this.peek('#')) while (this.pos < this.text.length && !this.peek('\n')) this.pos++;
    if (this.peek('\r\n')) this.pos += 2;
    else if (this.peek('\n')) this.pos++;
    else if (this.pos < this.text.length) this.fail('unexpected text after a value');
  }
  keyPath(): string[] {
    const path: string[] = [];
    do {
      if (path.length) this.pos++;
      this.spaces();
      if (this.peek('"') || this.peek("'")) path.push(this.string());
      else {
        const bare = /^[A-Za-z0-9_-]+/.exec(this.text.slice(this.pos, this.pos + 256))?.[0];
        if (!bare) this.fail('a key is expected');
        path.push(bare);
        this.pos += bare.length;
      }
      this.spaces();
    } while (this.peek('.'));
    return path;
  }
  string(): string {
    const quote = this.text[this.pos];
    const multiline = this.peek(quote.repeat(3));
    const close = multiline ? quote.repeat(3) : quote;
    this.pos += close.length;
    if (multiline) this.pos += this.peek('\r\n') ? 2 : this.peek('\n') ? 1 : 0;
    let out = '';
    for (;;) {
      if (this.pos >= this.text.length || (!multiline && this.peek('\n'))) this.fail('the string is not closed');
      if (this.peek(close)) {
        this.pos += close.length;
        // Up to two quotes may stand right before the closing delimiter.
        while (multiline && this.peek(quote)) {
          out += quote;
          this.pos++;
        }
        return out;
      }
      if (quote === "'" || !this.peek('\\')) {
        out += this.text[this.pos++];
        continue;
      }
      const lineEnd = multiline ? /^\\[ \t]*\r?\n\s*/.exec(this.text.slice(this.pos))?.[0] : undefined;
      const hex = /^\\(?:x([0-9a-fA-F]{2})|u([0-9a-fA-F]{4})|U([0-9a-fA-F]{8}))/.exec(this.text.slice(this.pos, this.pos + 10));
      const simple = ESCAPES[this.text[this.pos + 1]];
      if (lineEnd) this.pos += lineEnd.length;
      else if (hex) {
        const code = Number.parseInt(hex[1] ?? hex[2] ?? hex[3], 16);
        if (code > 0x10ffff) this.fail('unknown character code');
        out += String.fromCodePoint(code);
        this.pos += hex[0].length;
      } else if (simple !== undefined) {
        out += simple;
        this.pos += 2;
      } else this.fail('unknown escape in a string');
    }
  }
  value(): TomlValue {
    if (this.peek('"') || this.peek("'")) return this.string();
    if (this.peek('[')) {
      const items: TomlValue[] = [];
      this.pos++;
      for (;;) {
        this.blank();
        if (this.peek(']')) break;
        items.push(this.value());
        this.blank();
        if (this.peek(',')) this.pos++;
        else if (!this.peek(']')) this.fail('"," or "]" is expected');
      }
      this.pos++;
      return items;
    }
    if (this.peek('{')) {
      const table: Record<string, TomlValue> = {};
      this.pos++;
      for (;;) {
        this.blank();
        if (this.peek('}')) break;
        const key = this.keyPath().join('.');
        this.assign();
        table[key] = this.value();
        this.blank();
        if (this.peek(',')) this.pos++;
        else if (!this.peek('}')) this.fail('"," or "}" is expected');
      }
      this.pos++;
      return table;
    }
    // Numbers, booleans and dates: kept as text unless they are plain, nothing here needs them.
    const raw = /^[^\s,\]}#]+(?: \d{2}:[^\s,\]}#]+)?/.exec(this.text.slice(this.pos, this.pos + 256))?.[0];
    if (!raw || !/^(?:true|false|[+-]?(?:\d[\w.:+ -]*|inf|nan))$/.test(raw)) this.fail('a value is expected');
    this.pos += raw.length;
    return raw === 'true' ? true : raw === 'false' ? false : /^[+-]?\d+(?:\.\d+)?$/.test(raw) ? Number(raw) : raw;
  }
  assign(): void {
    this.spaces();
    if (!this.peek('=')) this.fail('"=" is expected');
    this.pos++;
    this.spaces();
  }
}

function statements(text: string): Statement[] {
  const reader = new Reader(text);
  if (reader.peek('\uFEFF')) reader.pos++;
  const result: Statement[] = [];
  let table: readonly string[] = [];
  for (;;) {
    reader.blank();
    if (reader.pos >= text.length) return result;
    // The indent belongs to the statement.
    const start = text.lastIndexOf('\n', reader.pos - 1) + 1;
    if (reader.peek('[')) {
      const kind = reader.peek('[[') ? 'array-table' : 'table';
      const brackets = kind === 'table' ? 1 : 2;
      reader.pos += brackets;
      table = reader.keyPath();
      if (!reader.peek(']'.repeat(brackets))) reader.fail('"]" is expected');
      reader.pos += brackets;
      reader.endOfLine();
      result.push({ kind, path: table, start, end: reader.pos, tableDepth: table.length });
    } else {
      const key = reader.keyPath();
      reader.assign();
      const value = reader.value();
      reader.endOfLine();
      result.push({ kind: 'pair', path: [...table, ...key], start, end: reader.pos, tableDepth: table.length, value });
    }
  }
}

const startsWith = (path: readonly string[], prefix: readonly string[]) => prefix.every((p, i) => path[i] === p);
const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && startsWith(a, b);

/** JSON strings are valid TOML basic strings, except for DEL, which TOML wants escaped. */
const text = (value: string) => JSON.stringify(value).replace(/\u007f/g, '\\u007f');
const key = (name: string) => (/^[A-Za-z0-9_-]+$/.test(name) ? name : text(name));

export interface TomlServer {
  readonly command?: string;
  readonly args?: readonly string[];
  readonly env: Readonly<Record<string, string>>;
}

const SECTION = 'mcp_servers';

function find(source: string, name: string) {
  const all = statements(source);
  const root = [SECTION, name];
  const envPath = [...root, 'env'];
  const header = all.find((s) => s.kind === 'table' && same(s.path, root));
  const envHeader = all.find((s) => s.kind === 'table' && same(s.path, envPath));
  // The same server can be written as dotted keys or inline tables; editing those would mean guessing.
  const other = all.find(
    (s) =>
      (s.kind === 'pair' && s.tableDepth < 2 && (same(s.path, [SECTION]) || startsWith(s.path, root))) ||
      (s.kind === 'array-table' && startsWith(root, s.path.slice(0, 2)) && s.path[0] === SECTION),
  );
  if (other) {
    const line = source.slice(0, other.start).split('\n').length;
    throw new TomlError(`line ${line}: ${other.path.slice(0, 2).join('.')} is not written as a [${SECTION}.${name}] table; change it by hand`);
  }
  const own = all.filter((s) => s.kind === 'pair' && s.tableDepth === 2 && startsWith(s.path, root));
  const inlineEnv = own.find((s) => same(s.path, envPath));
  const envPairs = [
    ...own.filter((s) => s.path.length === 4 && startsWith(s.path, envPath)),
    ...all.filter((s) => s.kind === 'pair' && s.tableDepth === 3 && s.path.length === 4 && startsWith(s.path, envPath)),
  ];
  return { header, envHeader, own, inlineEnv, envPairs };
}

/** The server as the config has it, or undefined. */
export function readTomlServer(source: string, name: string): TomlServer | undefined {
  const { header, envHeader, own, inlineEnv, envPairs } = find(source, name);
  if (!header && !envHeader) return undefined;
  const valueOf = (field: string) => own.find((s) => same(s.path, [SECTION, name, field]))?.value;
  const command = valueOf('command');
  const args = valueOf('args');
  const env = {
    ...(inlineEnv && typeof inlineEnv.value === 'object' ? (inlineEnv.value as Record<string, TomlValue>) : {}),
    ...Object.fromEntries(envPairs.map((s) => [s.path[3], s.value as TomlValue])),
  };
  return {
    command: typeof command === 'string' ? command : undefined,
    args: Array.isArray(args) ? args.map(String) : undefined,
    env: Object.fromEntries(Object.entries(env).filter((e): e is [string, string] => typeof e[1] === 'string')),
  };
}

/**
 * Adds the server or updates its command, args and the given variables. `defaults` (numbers such as timeouts) are
 * written only when the user has not set them. Other keys of the server, tool approvals for one, are kept.
 */
export function writeTomlServer(
  source: string,
  name: string,
  server: { readonly command: string; readonly args: readonly string[]; readonly env?: Readonly<Record<string, string>> },
  defaults: Readonly<Record<string, number>> = {},
): string {
  const eol = source.includes('\r\n') ? '\r\n' : '\n';
  const { header, envHeader, own, inlineEnv, envPairs } = find(source, name);
  const has = (field: string) => own.some((s) => same(s.path, [SECTION, name, field]));
  const env = Object.entries(server.env ?? {});
  const main = [
    `command = ${text(server.command)}`,
    `args = [${server.args.map(text).join(', ')}]`,
    ...Object.entries(defaults).filter(([field]) => !has(field)).map(([field, value]) => `${field} = ${value}`),
  ];
  const envLines = env.map(([k, v]) => `${key(k)} = ${text(v)}`);

  const edits: { start: number; end: number; lines: readonly string[] }[] = [];
  const tail: string[] = [];
  if (header) {
    edits.push({ start: header.end, end: header.end, lines: main });
    for (const s of own) if (s.path.length === 3 && ['command', 'args'].includes(s.path[2])) edits.push({ start: s.start, end: s.end, lines: [] });
  } else {
    // A lone [mcp_servers.<name>.env] table may come before its parent.
    tail.push('', `[${SECTION}.${key(name)}]`, ...main);
  }
  if (env.length > 0) {
    if (inlineEnv) {
      const merged = { ...readTomlServer(source, name)?.env, ...server.env };
      const pairs = Object.entries(merged).map(([k, v]) => `${key(k)} = ${text(v)}`);
      edits.push({ start: inlineEnv.start, end: inlineEnv.end, lines: [`env = { ${pairs.join(', ')} }`] });
    } else {
      for (const s of envPairs) if (env.some(([k]) => k === s.path[3])) edits.push({ start: s.start, end: s.end, lines: [] });
      const dotted = envPairs.some((s) => s.tableDepth === 2);
      if (envHeader) edits.push({ start: envHeader.end, end: envHeader.end, lines: envLines });
      else if (dotted && header) edits.push({ start: header.end, end: header.end, lines: envLines.map((l) => `env.${l}`) });
      else tail.push('', `[${SECTION}.${key(name)}.env]`, ...envLines);
    }
  }

  let result = source;
  // From the end, so earlier offsets stay valid; an insertion goes after a removal at the same place.
  for (const e of edits.sort((a, b) => b.start - a.start || b.end - a.end)) {
    const before = result.slice(0, e.start);
    const gap = e.lines.length > 0 && before !== '' && !before.endsWith('\n') ? eol : '';
    result = before + gap + e.lines.map((l) => l + eol).join('') + result.slice(e.end);
  }
  if (tail.length > 0) {
    const body = result.replace(/\s+$/, '');
    result = (body ? body + eol : '') + (body ? tail : tail.slice(1)).map((l) => l + eol).join('');
  }
  statements(result); // Never hand back a file the agent could not read.
  return result;
}
