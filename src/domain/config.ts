export interface RepositoryConfig {
  readonly path?: string;
  readonly user?: string;
  readonly password?: string;
}

export interface ExtensionConfig {
  readonly name: string;
  readonly src?: string;
  readonly repository?: RepositoryConfig;
}

export interface DatabaseConfig {
  readonly id: string;
  readonly name?: string;
  readonly type: 'file' | 'server';
  readonly path?: string;
  readonly server?: string;
  readonly ref?: string;
  readonly v8path?: string;
  readonly user?: string;
  readonly password?: string;
  readonly aliases?: readonly string[];
  readonly branches?: readonly string[];
  readonly configSrc?: string;
  readonly webUrl?: string;
  readonly repository?: RepositoryConfig;
  readonly extensions?: readonly ExtensionConfig[];
}

export interface VanessaSettings {
  readonly port?: number;
  readonly host?: string;
  readonly epfPath?: string;
  readonly settingsPath?: string;
  readonly startTimeoutSec?: number;
}

export interface ProjectConfig {
  readonly sourceFile?: string;
  readonly format: 'v8-project' | 'autumn-properties' | 'default';
  readonly projectDir: string;
  readonly v8path?: string;
  readonly secureCommandLine?: boolean;
  readonly defaultDatabase?: string;
  readonly databases: readonly DatabaseConfig[];
  readonly webTest?: {
    readonly stateDir?: string;
  };
  readonly webPath?: string;
  readonly ffmpegPath?: string;
  readonly tts?: {
    readonly provider?: string;
    readonly voice?: string;
  };
  readonly vanessa?: VanessaSettings;
  readonly rawIbConnection?: string;
  readonly v8version?: string;
}

export function buildConnectionString(db: DatabaseConfig): string {
  if (db.type === 'file') {
    if (!db.path) {
      throw new Error(`Database "${db.id}" is type "file" but has no path`);
    }
    return `/F"${db.path}"`;
  }
  if (!db.server || !db.ref) {
    throw new Error(`Database "${db.id}" is type "server" but requires server and ref`);
  }
  return `/S"${db.server}\\${db.ref}"`;
}

export function parseIbConnection(ibConnection: string): { type: 'file'; path: string } | { type: 'server'; server: string; ref: string } | null {
  const trimmed = ibConnection.trim();
  const fileMatch = trimmed.match(/^(?:\/F|File=)"?([^";]+)"?/i);
  if (fileMatch) {
    return { type: 'file', path: fileMatch[1].trim() };
  }
  const serverMatch = trimmed.match(/^(?:\/S|Srvr=)"?([^";\\]+)[\\/]([^";]+)"?/i);
  if (serverMatch) {
    return { type: 'server', server: serverMatch[1].trim(), ref: serverMatch[2].trim() };
  }
  const srvRefMatch = trimmed.match(/Srvr="?([^";]+)"?;Ref="?([^";]+)"?/i);
  if (srvRefMatch) {
    return { type: 'server', server: srvRefMatch[1].trim(), ref: srvRefMatch[2].trim() };
  }
  return null;
}

export function redactCommandArgs(args: readonly string[]): string[] {
  const redacted: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (/^\/P/i.test(arg)) {
      redacted.push('/P***');
    } else if (/^\/UC/.test(arg)) {
      // unlock code for infobases with blocked sessions (case-sensitive: /UpdateDBCfg, /UseTemplate are not secrets)
      redacted.push('/UC***');
    } else if (/^\/Pwd/i.test(arg)) {
      redacted.push('/Pwd***');
    } else if (/^--password$/i.test(arg) && i + 1 < args.length) {
      redacted.push(arg, '***');
      i++;
    } else if (/^--password=/i.test(arg)) {
      redacted.push('--password=***');
    } else {
      redacted.push(arg);
    }
  }
  return redacted;
}
