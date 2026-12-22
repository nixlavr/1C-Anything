import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { type Result, err, ok } from '../../domain/index.js';

export interface DiscoveredBinary {
  readonly name: string;
  readonly path: string;
  readonly version?: string;
}

export interface PlatformEnvironment {
  readonly platform: NodeJS.Platform;
  readonly arch: string;
  readonly nodeVersion: string;
  readonly binaries: {
    readonly designer?: DiscoveredBinary;
    readonly thinClient?: DiscoveredBinary;
    readonly ibcmd?: DiscoveredBinary;
    readonly oscript?: DiscoveredBinary;
    readonly rac?: DiscoveredBinary;
    readonly ras?: DiscoveredBinary;
    readonly chromium?: DiscoveredBinary;
    readonly firefox?: DiscoveredBinary;
    readonly ffmpeg?: DiscoveredBinary;
  };
  readonly installed1CVersions: readonly string[];
}

function whichBinary(candidates: readonly string[]): string | undefined {
  const isWin = process.platform === 'win32';
  const tool = isWin ? 'where' : 'which';
  for (const name of candidates) {
    try {
      const out = execFileSync(tool, [name], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
        .split(/\r?\n/)[0]
        ?.trim();
      if (out && existsSync(out)) {
        return out;
      }
    } catch {
      continue;
    }
  }
  return undefined;
}

function find1CVersionsFromFs(): { versions: string[]; bins: string[] } {
  const versions: string[] = [];
  const bins: string[] = [];
  const roots =
    process.platform === 'win32'
      ? ['C:\\Program Files\\1cv8', 'C:\\Program Files (x86)\\1cv8']
      : ['/opt/1cv8/x86_64', '/opt/1cv8/i386', '/opt/1C/v8.3/x86_64', '/opt/1C/v8.3/i386'];

  for (const root of roots) {
    if (!existsSync(root)) continue;
    try {
      for (const entry of readdirSync(root)) {
        if (/^8\.\d+\.\d+/.test(entry)) {
          versions.push(entry);
          const binPath = process.platform === 'win32' ? join(root, entry, 'bin') : join(root, entry);
          if (existsSync(binPath)) bins.push(binPath);
        }
      }
    } catch {
      continue;
    }
  }
  versions.sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
  return { versions, bins };
}

function findBinaryInDirs(dirs: readonly string[], names: readonly string[]): string | undefined {
  for (const dir of dirs) {
    for (const name of names) {
      const candidate = join(dir, name);
      if (existsSync(candidate)) {
        return candidate;
      }
    }
  }
  return undefined;
}

function readOscriptVersion(binPath: string): string | undefined {
  try {
    const out = execFileSync(binPath, ['-v'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 3000 });
    return out.trim().split(/\r?\n/)[0];
  } catch {
    return undefined;
  }
}

export function discover1CBinary(
  kind: 'designer' | 'thinClient' | 'ibcmd' = 'designer',
  explicitV8Path?: string,
): string | undefined {
  const isWin = process.platform === 'win32';
  const namesByKind = {
    designer: isWin ? ['1cv8.exe'] : ['1cv8'],
    thinClient: isWin ? ['1cv8c.exe'] : ['1cv8c'],
    ibcmd: isWin ? ['ibcmd.exe'] : ['ibcmd'],
  };
  const names = namesByKind[kind];

  if (explicitV8Path) {
    if (existsSync(explicitV8Path)) {
      const inDir = findBinaryInDirs([explicitV8Path], names);
      if (inDir) return inDir;
      if (names.some((n) => explicitV8Path.toLowerCase().endsWith(n.toLowerCase()))) {
        return explicitV8Path;
      }
    }
  }

  const fromPath = whichBinary(names);
  if (fromPath) return fromPath;

  const { bins } = find1CVersionsFromFs();
  return findBinaryInDirs(bins, names);
}

/** A 1C platform the user pointed at, as a value for `v8path` / `V8PATH`. */
export interface PlatformLocation {
  /** The value to store: the folder with the binaries, or an `ibcmd` file to route every operation through it. */
  readonly v8path: string;
  readonly designer?: string;
  readonly thinClient?: string;
  readonly ibcmd?: string;
  /** Taken from the path (`8.3.27.2342`), when it has one. */
  readonly version?: string;
}

/**
 * Turns a path the user typed into a `v8path`: the folder with 1cv8 / 1cv8c / ibcmd, the version folder above
 * its `bin` (`C:\1cv8\8.3.27.2342` → `…\bin`), or one of the binaries. 1cv8 and 1cv8c give their folder, so
 * that both clients are found; ibcmd stays a file, which sends every operation through ibcmd.
 */
export function resolvePlatformPath(input: string, platform: NodeJS.Platform = process.platform): Result<PlatformLocation> {
  const exe = platform === 'win32' ? '.exe' : '';
  const names = { designer: `1cv8${exe}`, thinClient: `1cv8c${exe}`, ibcmd: `ibcmd${exe}` } as const;
  const path = resolve(input.trim().replace(/^["']|["']$/g, ''));
  const remediation = `Pass the folder that holds ${names.designer} and ${names.thinClient}, e.g. ${
    platform === 'win32' ? 'C:\\Program Files\\1cv8\\8.3.27.2342\\bin' : '/opt/1cv8/x86_64/8.3.27.2342'
  }.`;
  if (!input.trim() || !existsSync(path)) return err('NOT_FOUND', `1C platform path not found: ${path}`, { remediation });

  const version = /(\d+\.\d+\.\d+\.\d+)/.exec(path)?.[1];
  const inDir = (dir: string): Omit<PlatformLocation, 'v8path' | 'version'> => {
    const found = (name: string) => (existsSync(join(dir, name)) ? join(dir, name) : undefined);
    return { designer: found(names.designer), thinClient: found(names.thinClient), ibcmd: found(names.ibcmd) };
  };

  if (statSync(path).isFile()) {
    const file = basename(path).toLowerCase();
    if (file === names.ibcmd) return ok({ v8path: path, ibcmd: path, version });
    if (file === names.designer || file === names.thinClient) return ok({ v8path: dirname(path), ...inDir(dirname(path)), version });
    return err('INVALID_INPUT', `Not a 1C platform binary: ${path}`, { remediation });
  }
  for (const dir of [path, join(path, 'bin')]) {
    const bins = inDir(dir);
    if (bins.designer || bins.thinClient || bins.ibcmd) return ok({ v8path: dir, ...bins, version });
  }
  return err('NOT_FOUND', `No ${names.designer}, ${names.thinClient} or ${names.ibcmd} in ${path} or its bin folder.`, { remediation });
}

export function discoverEnvironment(explicitV8Path?: string): PlatformEnvironment {
  const designerPath = discover1CBinary('designer', explicitV8Path);
  const thinClientPath = discover1CBinary('thinClient', explicitV8Path);
  const ibcmdPath = discover1CBinary('ibcmd', explicitV8Path);
  const oscriptPath = whichBinary(process.platform === 'win32' ? ['oscript.exe', 'oscript'] : ['oscript']);
  const racPath = whichBinary(process.platform === 'win32' ? ['rac.exe'] : ['rac']);
  const rasPath = whichBinary(process.platform === 'win32' ? ['ras.exe'] : ['ras']);
  const chromiumPath = whichBinary(['chromium', 'chromium-browser', 'google-chrome', 'google-chrome-stable']);
  const firefoxPath = whichBinary(['firefox']);
  const ffmpegPath = whichBinary(['ffmpeg']);
  const { versions } = find1CVersionsFromFs();

  return {
    platform: process.platform,
    arch: process.arch,
    nodeVersion: process.version,
    binaries: {
      ...(designerPath ? { designer: { name: '1cv8', path: designerPath } } : {}),
      ...(thinClientPath ? { thinClient: { name: '1cv8c', path: thinClientPath } } : {}),
      ...(ibcmdPath ? { ibcmd: { name: 'ibcmd', path: ibcmdPath } } : {}),
      ...(oscriptPath
        ? { oscript: { name: 'oscript', path: oscriptPath, version: readOscriptVersion(oscriptPath) } }
        : {}),
      ...(racPath ? { rac: { name: 'rac', path: racPath } } : {}),
      ...(rasPath ? { ras: { name: 'ras', path: rasPath } } : {}),
      ...(chromiumPath ? { chromium: { name: 'chromium', path: chromiumPath } } : {}),
      ...(firefoxPath ? { firefox: { name: 'firefox', path: firefoxPath } } : {}),
      ...(ffmpegPath ? { ffmpeg: { name: 'ffmpeg', path: ffmpegPath } } : {}),
    },
    installed1CVersions: versions,
  };
}
