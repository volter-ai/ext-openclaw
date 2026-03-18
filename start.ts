/**
 * Volter extension entrypoint for OpenClaw.
 *
 * Spawns `openclaw gateway` as a child process, pointing it at the
 * allocated port. If no existing OpenClaw config is found, generates
 * a minimal one so the dashboard is immediately usable.
 *
 * Run standalone:
 *   OPENCLAW_PORT=24350 npx tsx start.ts
 */

import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const PORT = parseInt(process.env['OPENCLAW_PORT'] ?? '', 10);
if (!PORT || Number.isNaN(PORT)) {
  console.error('OPENCLAW_PORT env var is required');
  process.exit(1);
}

const WORKSPACE_ROOT = process.cwd();

/**
 * Locate existing OpenClaw config directory.
 * Priority: workspace `.openclaw/` > home `~/.openclaw/`
 */
function findConfigDir(): string | null {
  const workspaceConfig = path.join(WORKSPACE_ROOT, '.openclaw');
  if (fs.existsSync(workspaceConfig)) return workspaceConfig;

  const homeConfig = path.join(os.homedir(), '.openclaw');
  if (fs.existsSync(homeConfig)) return homeConfig;

  return null;
}

/**
 * Create a minimal OpenClaw state dir so the gateway starts with a
 * working dashboard. Users can reconfigure through the UI afterward.
 *
 * Port and bind are passed as CLI flags, not baked into config —
 * config file values would be overridden anyway.
 */
function ensureStateDir(): string {
  const stateDir = path.join(WORKSPACE_ROOT, '.openclaw');
  fs.mkdirSync(stateDir, { recursive: true });
  return stateDir;
}

function main(): void {
  const existingConfig = findConfigDir();
  const stateDir = existingConfig ?? ensureStateDir();
  console.log(`Using OpenClaw state dir: ${stateDir}`);

  // Resolve the openclaw binary from node_modules
  const openclawBin = path.join(import.meta.dirname, 'node_modules', '.bin', 'openclaw');

  // `gateway run` starts the gateway in the foreground.
  // --bind lan  → bind to 0.0.0.0 (not loopback) so tunnel/proxy can reach it
  // --auth token + --token → OpenClaw refuses --bind lan with --auth none (safety check),
  //   so we generate a random token. The dashboard handles token auth via sessionStorage.
  // --allow-unconfigured → start even without gateway.mode=local in config
  const gatewayToken = crypto.randomBytes(16).toString('hex');
  const child: ChildProcess = spawn(
    openclawBin,
    ['gateway', 'run', '--port', String(PORT), '--bind', 'lan', '--auth', 'token', '--token', gatewayToken, '--allow-unconfigured'],
    {
      cwd: WORKSPACE_ROOT,
      env: {
        ...process.env,
        OPENCLAW_STATE_DIR: stateDir,
      },
      stdio: ['ignore', 'inherit', 'inherit'],
    },
  );
  console.log(`OpenClaw gateway token: ${gatewayToken}`);

  child.on('error', (err) => {
    console.error('Failed to start OpenClaw gateway:', err);
    process.exit(1);
  });

  child.on('exit', (code, signal) => {
    if (signal) {
      console.log(`OpenClaw gateway killed by ${signal}`);
    } else {
      console.log(`OpenClaw gateway exited with code ${code}`);
    }
    process.exit(code ?? 1);
  });

  const shutdown = () => {
    console.log('Shutting down OpenClaw gateway...');
    child.kill('SIGTERM');
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

main();
