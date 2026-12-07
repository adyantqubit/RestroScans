/** @type {import('next').NextConfig} */
const fs = require('fs');
const path = require('path');

function readEnvFile(name) {
  const file = path.join(__dirname, name);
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

// Next loads .env.local before .env.production, so a local file would override `next build`.
// Production builds and `next start` use .env.production only.
if (process.env.NODE_ENV === 'production') {
  const production = readEnvFile('.env.production');
  if (production) {
    const local = readEnvFile('.env.local') || {};
    for (const key of Object.keys(local)) {
      if (!(key in production)) delete process.env[key];
    }
    Object.assign(process.env, production);
  }
}

const baseDomain = process.env.NEXT_PUBLIC_BASE_DOMAIN || 'restroscans.com';
const apiOrigin = process.env.NEXT_PUBLIC_API_ORIGIN || 'http://127.0.0.1:8000';

const nextConfig = {
  reactStrictMode: false,
  // Restaurant sites are opened as <tenant>.<BASE_DOMAIN>, not localhost.
  allowedDevOrigins: [baseDomain, `*.${baseDomain}`],
  // The API paths end in "/". Next would redirect them to the slashless form, and Django would redirect back, forever.
  skipTrailingSlashRedirect: true,
  images: { unoptimized: true },
  async rewrites() {
    return [
      { source: '/api/:path*/', destination: `${apiOrigin}/api/:path*/` },
      { source: '/api/:path*', destination: `${apiOrigin}/api/:path*` },
      { source: '/media/:path*', destination: `${apiOrigin}/media/:path*` },
    ];
  },
};

module.exports = nextConfig;
