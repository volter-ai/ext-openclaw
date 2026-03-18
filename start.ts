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
 * Create a minimal OpenClaw config so the gateway starts with a
 * working dashboard. Users can reconfigure through the UI afterward.
 */
function createMinimalConfig(): string {
  const configDir = path.join(WORKSPACE_ROOT, '.openclaw');
  fs.mkdirSync(configDir, { recursive: true });

  const config = {
    gateway: {
      host: '0.0.0.0',
      port: PORT,
      auth: { enabled: false },
    },
    providers: {},
    channels: {},
    skills: {},
  };

  const configPath = path.join(configDir, 'openclaw.json');
  fs.writeFileSync(configPath, JSON.stringify(config, null, 2));
  console.log(`Created minimal OpenClaw config at ${configPath}`);
  return configDir;
}

function main(): void {
  const existingConfig = findConfigDir();
  const configDir = existingConfig ?? createMinimalConfig();
  console.log(`Using OpenClaw config from ${configDir}`);

  // Resolve the openclaw binary from node_modules
  const openclawBin = path.join(import.meta.dirname, 'node_modules', '.bin', 'openclaw');

  const child: ChildProcess = spawn(
    openclawBin,
    ['gateway', '--port', String(PORT), '--host', '0.0.0.0'],
    {
      cwd: WORKSPACE_ROOT,
      env: {
        ...process.env,
        OPENCLAW_CONFIG_DIR: configDir,
      },
      stdio: ['ignore', 'inherit', 'inherit'],
    },
  );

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
