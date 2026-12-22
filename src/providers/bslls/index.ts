// BSL Language Server (https://github.com/1c-syntax/bsl-language-server, LGPL-3.0): installed from the
// official GitHub release (application image with its own Java runtime), used as a linter and formatter.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  createWriteStream,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { pipeline } from 'node:stream/promises';
import { type Result, err, ok } from '../../domain/index.js';
import { runProcess } from '../platform/runner.js';
import { standardsForDiagnostic } from '../standards/index.js';

export const BSL_LS_REPOSITORY = '1c-syntax/bsl-language-server';
const API = `https://api.github.com/repos/${BSL_LS_REPOSITORY}`;

export function bslLsCacheDir(...segments: string[]): string {
  const base =
    process.env.XDG_CACHE_HOME ||
    (process.platform === 'win32' ? process.env.LOCALAPPDATA : undefined) ||
    join(homedir(), '.cache');
  return join(base, '1c-anything', 'bsl-ls', ...segments);
}

/** Release asset with the application image for this OS, and the executable inside it. */
export function platformImage(platform: NodeJS.Platform = process.platform): {
  readonly asset: string;
  readonly executable: string;
} {
  if (platform === 'win32') return { asset: 'bsl-language-server_win.zip', executable: 'bsl-language-server/bsl-language-server.exe' };
  if (platform === 'darwin') {
    return { asset: 'bsl-language-server_mac.zip', executable: 'bsl-language-server.app/Contents/MacOS/bsl-language-server' };
  }
  return { asset: 'bsl-language-server_nix.zip', executable: 'bsl-language-server/bin/bsl-language-server' };
}

export interface BslLsInstallation {
  readonly version: string;
  readonly executable: string;
  readonly asset: string;
  readonly sha256: string;
  readonly installedAt: string;
  readonly source: string;
}

interface GithubRelease {
  readonly tag_name: string;
  readonly prerelease: boolean;
  readonly html_url: string;
  readonly assets: readonly {
    readonly name: string;
    readonly size: number;
    readonly digest?: string | null;
    readonly browser_download_url: string;
  }[];
}

function githubHeaders(): Record<string, string> {
  const headers: Record<string, string> = { Accept: 'application/vnd.github+json', 'User-Agent': '1c-anything' };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  return headers;
}

async function fetchRelease(version?: string, prerelease?: boolean): Promise<Result<GithubRelease>> {
  const tag = version ? (version.startsWith('v') ? version : `v${version}`) : undefined;
  const url = tag ? `${API}/releases/tags/${tag}` : prerelease ? `${API}/releases?per_page=10` : `${API}/releases/latest`;
  try {
    const res = await fetch(url, { headers: githubHeaders(), signal: AbortSignal.timeout(30_000) });
    if (res.status === 404) return err('NOT_FOUND', `BSL Language Server release ${tag ?? ''} not found.`);
    if (!res.ok) {
      return err('EXECUTION_FAILED', `GitHub API answered ${res.status} for ${url}.`, {
        remediation: res.status === 403 ? 'GitHub rate limit: retry later or set GITHUB_TOKEN.' : undefined,
      });
    }
    const body = (await res.json()) as GithubRelease | GithubRelease[];
    const release = Array.isArray(body) ? body[0] : body;
    if (!release) return err('NOT_FOUND', 'No BSL Language Server releases found.');
    return ok(release);
  } catch (cause) {
    return err('EXECUTION_FAILED', `Cannot reach GitHub (${url}).`, { cause });
  }
}

function readInstallation(dir: string): BslLsInstallation | undefined {
  try {
    const info = JSON.parse(readFileSync(join(dir, 'install.json'), 'utf8')) as BslLsInstallation;
    return existsSync(info.executable) ? info : undefined;
  } catch {
    return undefined;
  }
}

function compareVersions(a: string, b: string): number {
  const parts = (v: string) => v.replace(/^v/, '').split(/[.-]/).map((p) => (/^\d+$/.test(p) ? Number(p) : p));
  const [pa, pb] = [parts(a), parts(b)];
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const [x, y] = [pa[i], pb[i]];
    if (x === undefined) return typeof y === 'string' ? 1 : -1; // 1.1.0 > 1.1.0-rc.1
    if (y === undefined) return typeof x === 'string' ? -1 : 1;
    if (x === y) continue;
    if (typeof x === 'number' && typeof y === 'number') return x - y;
    return String(x).localeCompare(String(y));
  }
  return 0;
}

export function listBslLsInstallations(): BslLsInstallation[] {
  const root = bslLsCacheDir();
  if (!existsSync(root)) return [];
  return readdirSync(root)
    .map((d) => readInstallation(join(root, d)))
    .filter((x): x is BslLsInstallation => Boolean(x))
    .sort((a, b) => compareVersions(b.version, a.version));
}

async function download(url: string, target: string, timeoutMs: number): Promise<Result<string>> {
  try {
    const res = await fetch(url, { headers: { 'User-Agent': '1c-anything' }, signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok || !res.body) return err('EXECUTION_FAILED', `Download failed (${res.status}): ${url}`);
    const hash = createHash('sha256');
    const body = Readable.fromWeb(res.body as import('node:stream/web').ReadableStream<Uint8Array>);
    body.on('data', (chunk: Buffer) => hash.update(chunk));
    await pipeline(body, createWriteStream(target));
    return ok(hash.digest('hex'));
  } catch (cause) {
    return err('EXECUTION_FAILED', `Download failed: ${url}`, { cause });
  }
}

function extract(zip: string, dir: string): Result<void> {
  const run =
    process.platform === 'win32'
      ? spawnSync('powershell.exe', ['-NoProfile', '-Command', `Expand-Archive -LiteralPath '${zip}' -DestinationPath '${dir}' -Force`], { encoding: 'utf8' })
      : spawnSync('unzip', ['-q', '-o', zip, '-d', dir], { encoding: 'utf8' });
  if (run.error || run.status !== 0) {
    return err('EXECUTION_FAILED', `Cannot unpack ${zip}: ${run.error?.message ?? run.stderr}`, {
      remediation: process.platform === 'win32' ? undefined : 'Install unzip.',
    });
  }
  return ok(undefined);
}

/**
 * Installs BSL Language Server from its GitHub release into the per-user cache. The archive is checked
 * against the sha256 digest GitHub publishes for the asset; an archive without a digest is refused.
 */
export async function installBslLs(
  options: { readonly version?: string; readonly prerelease?: boolean; readonly force?: boolean; readonly timeoutMs?: number } = {},
): Promise<Result<BslLsInstallation & { readonly alreadyInstalled: boolean }>> {
  const release = await fetchRelease(options.version, options.prerelease);
  if (!release.ok) return release;
  const version = release.value.tag_name.replace(/^v/, '');
  const dir = bslLsCacheDir(version);
  const existing = readInstallation(dir);
  if (existing && !options.force) return ok({ ...existing, alreadyInstalled: true });

  const image = platformImage();
  const asset = release.value.assets.find((a) => a.name === image.asset);
  if (!asset) {
    return err('NOT_FOUND', `Release ${release.value.tag_name} has no ${image.asset}.`, {
      details: { assets: release.value.assets.map((a) => a.name) },
    });
  }
  const expected = asset.digest?.startsWith('sha256:') ? asset.digest.slice(7) : undefined;
  if (!expected) {
    return err('UNSUPPORTED', `GitHub publishes no sha256 digest for ${asset.name} of ${release.value.tag_name}; refusing an unverified download.`);
  }

  mkdirSync(bslLsCacheDir(), { recursive: true, mode: 0o700 });
  const work = mkdtempSync(join(bslLsCacheDir(), `.install-${version}-`));
  try {
    const zip = join(work, asset.name);
    const sha = await download(asset.browser_download_url, zip, options.timeoutMs ?? 600_000);
    if (!sha.ok) return sha;
    if (sha.value !== expected) {
      return err('EXECUTION_FAILED', `Checksum mismatch for ${asset.name}: expected ${expected}, got ${sha.value}.`);
    }
    const unpacked = join(work, 'image');
    const ex = extract(zip, unpacked);
    if (!ex.ok) return ex;
    const executable = join(unpacked, image.executable);
    if (!existsSync(executable)) return err('NOT_FOUND', `${image.executable} is not in ${asset.name}.`);
    if (process.platform !== 'win32') chmodSync(executable, 0o755);

    rmSync(dir, { recursive: true, force: true });
    renameSync(unpacked, dir);
    const info: BslLsInstallation = {
      version,
      executable: join(dir, image.executable),
      asset: asset.name,
      sha256: sha.value,
      installedAt: new Date().toISOString(),
      source: release.value.html_url,
    };
    writeFileSync(join(dir, 'install.json'), `${JSON.stringify(info, null, 2)}\n`);
    const check = await bslLsVersion(info.executable);
    if (!check.ok) {
      return err('EXECUTION_FAILED', `BSL Language Server ${version} is installed but does not start: ${check.error.message}`, {
        details: { executable: info.executable },
        remediation:
          process.platform === 'linux'
            ? 'The Linux image is built for glibc distributions; on NixOS enable programs.nix-ld.'
            : undefined,
      });
    }
    return ok({ ...info, alreadyInstalled: false });
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

async function bslLsVersion(command: string, prefix: readonly string[] = []): Promise<Result<string>> {
  const res = await runProcess(command, [...prefix, '--version'], { timeoutMs: 60_000 });
  if (!res.ok) return res;
  const text = `${res.value.stdout}\n${res.value.stderr}`;
  if (res.value.exitCode !== 0) return err('EXECUTION_FAILED', text.trim().slice(-500) || `exit code ${res.value.exitCode}`);
  return ok(text.match(/version:?\s*(\S+)/i)?.[1] ?? text.trim().split('\n')[0]);
}

/** Explicit path, then BSL_LS_PATH, then the newest installation in the cache. */
export function resolveBslLs(path?: string): Result<{ readonly command: string; readonly prefix: readonly string[]; readonly version?: string }> {
  const explicit = path ?? process.env.BSL_LS_PATH;
  if (explicit) {
    if (!existsSync(explicit)) return err('NOT_FOUND', `BSL Language Server not found at ${explicit}.`);
    if (explicit.endsWith('.jar')) return ok({ command: 'java', prefix: ['-jar', explicit] });
    return ok({ command: explicit, prefix: [] });
  }
  const installed = listBslLsInstallations()[0];
  if (installed) return ok({ command: installed.executable, prefix: [], version: installed.version });
  return err('NOT_FOUND', 'BSL Language Server is not installed.', {
    remediation: 'Install it with bsl_install (`1ca bsl install`), or set BSL_LS_PATH.',
  });
}

export interface BslDiagnostic {
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly endLine: number;
  readonly severity: string;
  readonly code: string;
  readonly message: string;
  readonly standards?: readonly string[];
}

export interface BslLintReport {
  readonly srcDir: string;
  readonly files: number;
  readonly total: number;
  readonly bySeverity: Readonly<Record<string, number>>;
  readonly byCode: readonly { readonly code: string; readonly count: number; readonly standards?: readonly string[] }[];
  readonly diagnostics: readonly BslDiagnostic[];
  readonly truncated: boolean;
  readonly version?: string;
}

const SEVERITIES = ['Error', 'Warning', 'Information', 'Hint'] as const;

function severityName(value: unknown): string {
  if (typeof value === 'number') return SEVERITIES[value - 1] ?? String(value);
  return typeof value === 'string' ? value : 'Information';
}

function diagnosticCode(value: unknown): string {
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  if (value && typeof value === 'object') {
    const v = value as { left?: unknown; right?: unknown };
    return String(v.left ?? v.right ?? '');
  }
  return '';
}

interface RawReport {
  readonly fileinfos?: readonly {
    readonly path: string;
    readonly diagnostics?: readonly {
      readonly range?: { readonly start?: { readonly line?: number; readonly character?: number }; readonly end?: { readonly line?: number } };
      readonly severity?: unknown;
      readonly code?: unknown;
      readonly message?: string;
    }[];
  }[];
}

/** Report paths are relative to srcDir in newer versions and file:// URIs in 1.0.x. */
function reportPath(path: string, srcDir: string): string {
  const absolute = path.startsWith('file:') ? fileURLToPath(path) : resolve(srcDir, path);
  return relative(srcDir, absolute).replace(/\\/g, '/');
}

/** Turns bsl-json.json into a compact report; lines and columns are 1-based. */
export function summarizeBslReport(
  raw: RawReport,
  srcDir: string,
  options: { readonly files?: readonly string[]; readonly minSeverity?: string; readonly maxDiagnostics?: number } = {},
): Omit<BslLintReport, 'version'> {
  const wanted = options.files?.map((f) => relative(srcDir, resolve(srcDir, f)).replace(/\\/g, '/'));
  const maxRank = options.minSeverity ? SEVERITIES.indexOf(options.minSeverity as (typeof SEVERITIES)[number]) : SEVERITIES.length - 1;
  const all: BslDiagnostic[] = [];
  let files = 0;
  for (const info of raw.fileinfos ?? []) {
    const file = reportPath(String(info.path), srcDir);
    if (wanted && !wanted.some((w) => file === w || file.startsWith(`${w}/`))) continue;
    files += 1;
    for (const d of info.diagnostics ?? []) {
      const severity = severityName(d.severity);
      if (SEVERITIES.indexOf(severity as (typeof SEVERITIES)[number]) > maxRank) continue;
      const code = diagnosticCode(d.code);
      const standards = standardsForDiagnostic(`bslls:${code}`);
      all.push({
        file,
        line: (d.range?.start?.line ?? 0) + 1,
        column: (d.range?.start?.character ?? 0) + 1,
        endLine: (d.range?.end?.line ?? d.range?.start?.line ?? 0) + 1,
        severity,
        code,
        message: d.message ?? '',
        ...(standards.length ? { standards } : {}),
      });
    }
  }
  const rank = (d: BslDiagnostic) => SEVERITIES.indexOf(d.severity as (typeof SEVERITIES)[number]);
  all.sort((a, b) => rank(a) - rank(b) || a.file.localeCompare(b.file) || a.line - b.line);
  const bySeverity: Record<string, number> = {};
  const codes = new Map<string, number>();
  for (const d of all) {
    bySeverity[d.severity] = (bySeverity[d.severity] ?? 0) + 1;
    codes.set(d.code, (codes.get(d.code) ?? 0) + 1);
  }
  const limit = options.maxDiagnostics ?? 200;
  return {
    srcDir,
    files,
    total: all.length,
    bySeverity,
    byCode: [...codes]
      .sort((a, b) => b[1] - a[1])
      .map(([code, count]) => {
        const standards = standardsForDiagnostic(`bslls:${code}`);
        return { code, count, ...(standards.length ? { standards } : {}) };
      }),
    diagnostics: all.slice(0, limit),
    truncated: all.length > limit,
  };
}

function findConfiguration(srcDir: string, explicit?: string): string | undefined {
  if (explicit) return resolve(explicit);
  let dir = srcDir;
  for (let i = 0; i < 10; i++) {
    const candidate = join(dir, '.bsl-language-server.json');
    if (existsSync(candidate)) return candidate;
    const parent = resolve(dir, '..');
    if (parent === dir) break;
    dir = parent;
  }
  return undefined;
}

/**
 * Lints 1C sources (a configuration / extension dump directory or a single module) with
 * `bsl-language-server analyze`. A .bsl-language-server.json next to the sources or above them is used.
 */
export async function lintBsl(options: {
  readonly path: string;
  readonly files?: readonly string[];
  readonly minSeverity?: string;
  readonly maxDiagnostics?: number;
  readonly configuration?: string;
  readonly bslLsPath?: string;
  readonly timeoutMs?: number;
}): Promise<Result<BslLintReport>> {
  const target = resolve(options.path);
  if (!existsSync(target)) return err('NOT_FOUND', `${target} does not exist.`);
  const single = statSync(target).isFile();
  const srcDir = single ? resolve(target, '..') : target;
  const files = single ? [target, ...(options.files ?? [])] : options.files;
  if (options.minSeverity && !SEVERITIES.includes(options.minSeverity as (typeof SEVERITIES)[number])) {
    return err('INVALID_INPUT', `minSeverity must be one of ${SEVERITIES.join(', ')}.`);
  }
  const bin = resolveBslLs(options.bslLsPath);
  if (!bin.ok) return bin;

  const out = mkdtempSync(join(tmpdir(), '1ca-bsl-'));
  try {
    const args = [...bin.value.prefix, 'analyze', '--srcDir', srcDir, '--reporter', 'json', '--outputDir', out, '--silent'];
    const configuration = findConfiguration(srcDir, options.configuration);
    if (configuration) args.push('--configuration', configuration);
    const run = await runProcess(bin.value.command, args, { timeoutMs: options.timeoutMs ?? 600_000 });
    if (!run.ok) return run;
    const reportPath = join(out, 'bsl-json.json');
    if (!existsSync(reportPath)) {
      return err('EXECUTION_FAILED', `BSL Language Server produced no report (exit code ${run.value.exitCode}).`, {
        details: { stderr: run.value.stderr.slice(-2000), stdout: run.value.stdout.slice(-2000) },
      });
    }
    const raw = JSON.parse(readFileSync(reportPath, 'utf8')) as RawReport;
    const relFiles = files?.map((f) => (isAbsolute(f) ? relative(srcDir, f) : f));
    return ok({
      ...summarizeBslReport(raw, srcDir, { files: relFiles, minSeverity: options.minSeverity, maxDiagnostics: options.maxDiagnostics }),
      version: bin.value.version,
    });
  } catch (cause) {
    return err('EXECUTION_FAILED', 'Cannot read the BSL Language Server report.', { cause });
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}

/** Formats .bsl files in place (`bsl-language-server format`). */
export async function formatBsl(options: {
  readonly path: string;
  readonly bslLsPath?: string;
  readonly timeoutMs?: number;
}): Promise<Result<{ readonly path: string; readonly exitCode: number | null }>> {
  const target = resolve(options.path);
  if (!existsSync(target)) return err('NOT_FOUND', `${target} does not exist.`);
  const bin = resolveBslLs(options.bslLsPath);
  if (!bin.ok) return bin;
  const run = await runProcess(bin.value.command, [...bin.value.prefix, 'format', '--src', target, '--silent'], {
    timeoutMs: options.timeoutMs ?? 300_000,
  });
  if (!run.ok) return run;
  if (/Workspace context is not set|Scope 'workspace' is not active/.test(run.value.stderr)) {
    return err('UNSUPPORTED', `Formatting is broken in BSL Language Server ${bin.value.version ?? 'before 1.1.0-rc.7'} (fixed upstream in 1.1.0-rc.7); files were not changed.`, {
      remediation: 'Install a 1.1 release: bsl_install with prerelease: true (or version >= 1.1.0), or point BSL_LS_PATH to one.',
    });
  }
  if (run.value.exitCode !== 0) {
    return err('EXECUTION_FAILED', `bsl-language-server format exited with ${run.value.exitCode}.`, {
      details: { stderr: run.value.stderr.slice(-2000) },
    });
  }
  return ok({ path: target, exitCode: run.value.exitCode });
}

export async function bslLsStatus(path?: string): Promise<
  Result<{
    readonly installations: readonly BslLsInstallation[];
    readonly active?: { readonly command: string; readonly version: string };
    readonly cacheDir: string;
  }>
> {
  const installations = listBslLsInstallations();
  const bin = resolveBslLs(path);
  if (!bin.ok) return ok({ installations, cacheDir: bslLsCacheDir() });
  const version = await bslLsVersion(bin.value.command, bin.value.prefix);
  return ok({
    installations,
    active: { command: [bin.value.command, ...bin.value.prefix].join(' '), version: version.ok ? version.value : `not starting: ${version.error.message}` },
    cacheDir: bslLsCacheDir(),
  });
}
