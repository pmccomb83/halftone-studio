import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const electronBinary = require('electron');
const viteBin = path.join(rootDir, 'node_modules', 'vite', 'bin', 'vite.js');
const devServerUrl = 'http://localhost:3000';

const vite = spawn(process.execPath, [viteBin, '--mode', 'desktop', '--port', '3000', '--strictPort'], {
  cwd: rootDir,
  stdio: 'inherit',
});

let electron = null;
let stopping = false;

function stop(exitCode = 0) {
  if (stopping) return;
  stopping = true;
  if (electron && electron.exitCode === null) electron.kill();
  if (vite.exitCode === null) vite.kill();
  process.exitCode = exitCode;
}

function waitForServer(url, timeoutMs = 60000) {
  const startedAt = Date.now();
  return new Promise((resolve, reject) => {
    const attempt = () => {
      if (stopping) return;
      const request = http.get(url, (response) => {
        response.resume();
        if (response.statusCode && response.statusCode < 500) resolve();
        else retry();
      });
      request.on('error', retry);
      request.setTimeout(1500, () => request.destroy());
    };
    const retry = () => {
      if (Date.now() - startedAt > timeoutMs) {
        reject(new Error(`The Vite dev server did not answer at ${url}.`));
        return;
      }
      setTimeout(attempt, 250);
    };
    attempt();
  });
}

vite.on('exit', (code) => {
  if (!stopping) {
    console.error('The Vite dev server stopped before the desktop app opened.');
    process.exit(code ?? 1);
  }
});

process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));

try {
  await waitForServer(devServerUrl);
  electron = spawn(electronBinary, ['.'], {
    cwd: rootDir,
    stdio: 'inherit',
    env: { ...process.env, VITE_DEV_SERVER_URL: devServerUrl },
  });
  electron.on('exit', (code) => stop(code ?? 0));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  stop(1);
}
