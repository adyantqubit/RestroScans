const baseURL = '';

const isLoopbackHost = (host) => /^(localhost|127\.0\.0\.1|\[::1\])$/i.test(host) || /\.localhost$/i.test(host);

function wsOriginFromEnv(value) {
  const origin = String(value || '').trim().replace(/\/+$/, '');
  if (!origin || typeof window === 'undefined' || isLoopbackHost(window.location.hostname)) return origin;
  try {
    return isLoopbackHost(new URL(origin).hostname) ? '' : origin;
  } catch (err) {
    return '';
  }
}

const config = {
  siteURL: '',
  apiBaseURL: `${baseURL}/api/v1`,
  staticBaseURL: `${baseURL}`,
  apiTimeout: Number(process.env.NEXT_PUBLIC_API_TIMEOUT_MS) || 30000,
  wsOrigin: wsOriginFromEnv(process.env.NEXT_PUBLIC_WS_ORIGIN),
};

// SSE must reach Django with the restaurant hostname. The Next rewrite's upstream Host is 127.0.0.1.
// NEXT_PUBLIC_SSE_ORIGIN overrides this. Blank uses the API port on the restaurant host locally,
// and the page host in production (the proxy forwards the stream).
export function orderEventsOrigin() {
  const configured = String(process.env.NEXT_PUBLIC_SSE_ORIGIN || '').trim().replace(/\/+$/, '');
  if (typeof window === 'undefined') return configured;
  if (configured) {
    try {
      if (!isLoopbackHost(new URL(configured).hostname) || isLoopbackHost(window.location.hostname)) {
        return configured;
      }
    } catch (err) {
      // A bad override falls through to the derived origin.
    }
  }
  if (window.location.protocol === 'https:') return window.location.origin;
  // Local menu (port 3000) talks to Django on the API port. Production uses the page host.
  const devSite = isLoopbackHost(window.location.hostname) || window.location.port === '3000';
  try {
    const parsed = new URL(process.env.NEXT_PUBLIC_API_ORIGIN || '');
    if (devSite && parsed.port) {
      return `http://${window.location.hostname}:${parsed.port}`;
    }
  } catch (err) {
    return window.location.origin;
  }
  return window.location.origin;
}

export function mediaUrl(path) {
  if (typeof path !== "string") return "";
  const trimmed = path.trim();
  if (!trimmed || trimmed === "null" || trimmed === "undefined") return "";
  if (/^(https?:|data:|blob:)/i.test(trimmed)) return trimmed;
  return `${config.siteURL}${trimmed}`;
}

export function assetUrl(asset) {
  if (!asset) return "";
  if (typeof asset === "string") return asset;
  if (typeof asset.src === "string") return asset.src;
  if (typeof asset.default === "string") return asset.default;
  if (asset.default && asset.default !== asset) return assetUrl(asset.default);
  return "";
}

export default config;
