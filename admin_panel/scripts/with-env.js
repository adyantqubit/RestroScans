/**
 * Run Create React App with one env file.
 * CRA loads .env.local for `npm run build` as well, and that file overrides .env.production.
 * Variables set here are kept, because CRA does not replace a variable that already exists.
 * Keys that exist only in another env file are blanked so they cannot leak into this build.
 *
 * Usage: node scripts/with-env.js <env-file> <react-scripts args...>
 */
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const root = path.join(__dirname, '..');
const envFile = process.argv[2];
const command = process.argv.slice(3);

if (!envFile || command.length === 0) {
  console.error('Usage: node scripts/with-env.js <env-file> <react-scripts args...>');
  process.exit(1);
}

function readEnvFile(name) {
  const file = path.join(root, name);
  if (!fs.existsSync(file)) return null;
  const values = {};
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    values[key] = value;
  }
  return values;
}

const selectedName = path.basename(envFile);
const selected = readEnvFile(selectedName);
if (!selected) {
  console.error(`Missing admin_panel/${selectedName}`);
  process.exit(1);
}

const others = [
  '.env',
  '.env.local',
  '.env.development',
  '.env.production',
  '.env.development.local',
  '.env.production.local',
].filter((name) => name !== selectedName);

for (const name of others) {
  const extra = readEnvFile(name);
  if (!extra) continue;
  for (const key of Object.keys(extra)) {
    if (!(key in selected)) process.env[key] = '';
  }
}

Object.assign(process.env, selected);

const child = spawn('npx', ['react-scripts', ...command], {
  stdio: 'inherit',
  env: process.env,
  cwd: root,
  shell: true,
});

child.on('exit', (code) => process.exit(code == null ? 1 : code));
