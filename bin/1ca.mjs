#!/usr/bin/env node
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const distEntry = resolve(rootDir, 'dist', 'cli', 'index.js');

if (!existsSync(distEntry)) {
  console.error('1c-anything is not built yet. Run "npm run build" in ' + rootDir);
  process.exit(1);
}

await import(pathToFileURL(distEntry).href);
