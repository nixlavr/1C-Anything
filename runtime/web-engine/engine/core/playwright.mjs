import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { chromium as baseChromium } from 'playwright-core';

let cachedExecutablePath;
let resolved = false;

export function resolveChromiumExecutablePath() {
  if (resolved) return cachedExecutablePath;
  resolved = true;

  const envPath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CHROME_PATH;
  if (envPath && existsSync(envPath)) {
    cachedExecutablePath = envPath;
    return cachedExecutablePath;
  }

  try {
    const defaultPath = baseChromium.executablePath();
    if (defaultPath && existsSync(defaultPath)) {
      cachedExecutablePath = undefined;
      return cachedExecutablePath;
    }
  } catch {
    // bundled browser not installed; fall through to system lookup
  }

  const tool = process.platform === 'win32' ? 'where' : 'which';
  for (const name of ['chromium', 'chromium-browser', 'google-chrome', 'google-chrome-stable']) {
    try {
      const found = execFileSync(tool, [name], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
        .split(/\r?\n/)[0]
        ?.trim();
      if (found && existsSync(found)) {
        cachedExecutablePath = found;
        return cachedExecutablePath;
      }
    } catch {
      continue;
    }
  }

  return undefined;
}

export const chromium = new Proxy(baseChromium, {
  get(target, prop, receiver) {
    if (prop === 'launch') {
      return (options = {}) => {
        const executablePath = options.executablePath ?? resolveChromiumExecutablePath();
        return target.launch({ ...options, ...(executablePath ? { executablePath } : {}) });
      };
    }
    if (prop === 'launchPersistentContext') {
      return (userDataDir, options = {}) => {
        const executablePath = options.executablePath ?? resolveChromiumExecutablePath();
        return target.launchPersistentContext(userDataDir, {
          ...options,
          ...(executablePath ? { executablePath } : {}),
        });
      };
    }
    return Reflect.get(target, prop, receiver);
  },
});
