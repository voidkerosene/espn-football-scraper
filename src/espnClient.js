import { config } from "./config.js";
import { getCached, recordCacheBypass, setCached } from "./cache.js";
import { UpstreamError, UpstreamForbiddenError } from "./errors.js";

const CORE_BASE = "https://sports.core.api.espn.com/v2/sports/soccer";
const SITE_BASE = "https://site.api.espn.com/apis/site/v2/sports/soccer";
const WEB_BASE = "https://site.web.api.espn.com/apis/v2/sports/soccer";

const DEFAULT_HEADERS = {
  "accept": "application/json,text/plain,*/*",
  "accept-language": "en-IN,en;q=0.9,en-US;q=0.8",
  "cache-control": "no-cache",
  "pragma": "no-cache",
  "sec-fetch-dest": "empty",
  "sec-fetch-mode": "cors",
  "sec-fetch-site": "same-site",
  "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"
};

function withRegion(url) {
  const next = new URL(url);
  if (!next.searchParams.has("region")) next.searchParams.set("region", config.espnRegion);
  if (!next.searchParams.has("lang")) next.searchParams.set("lang", config.espnLang);
  return next.toString();
}

function buildUrl(base, path, params = {}) {
  const url = new URL(`${base}${path}`);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") {
      url.searchParams.set(key, String(value));
    }
  }
  return withRegion(url.toString());
}

function looksLikeWafChallenge(contentType, text) {
  return contentType.includes("text/html") && (
    text.includes("AwsWafIntegration") ||
    text.includes("challenge-container") ||
    text.includes("awswaf.com")
  );
}

export async function fetchJson(url, options = {}) {
  const cacheKey = `${url}:${JSON.stringify(options.headers ?? {})}`;
  const shouldCache = options.cache !== false;
  if (!shouldCache) recordCacheBypass();

  const cached = shouldCache ? await getCached(cacheKey) : undefined;
  if (cached) return cached;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.requestTimeoutMs);

  let response;
  let bodyText = "";
  try {
    response = await fetch(url, {
      headers: { ...DEFAULT_HEADERS, ...(options.headers ?? {}) },
      redirect: "follow",
      signal: controller.signal
    });
    bodyText = await response.text();
  } catch (error) {
    if (error.name === "AbortError") {
      throw new UpstreamError("ESPN request timed out.", { url });
    }
    throw new UpstreamError("ESPN request failed.", { url, details: error.message });
  } finally {
    clearTimeout(timer);
  }

  const contentType = response.headers.get("content-type") ?? "";

  if (response.status === 401 || response.status === 403 || looksLikeWafChallenge(contentType, bodyText)) {
    throw new UpstreamForbiddenError(
      "ESPN blocked the upstream request. The API sent browser-like headers, but ESPN may still require a WAF token for this resource.",
      { url, upstreamStatus: response.status }
    );
  }

  if (!response.ok) {
    throw new UpstreamError("ESPN returned an error response.", {
      url,
      upstreamStatus: response.status,
      details: bodyText.slice(0, 500)
    });
  }

  try {
    const json = JSON.parse(bodyText);
    const ttlMs = Number(options.ttlMs ?? config.cacheTtlMs);
    return shouldCache ? await setCached(cacheKey, json, ttlMs) : json;
  } catch {
    throw new UpstreamError("ESPN returned non-JSON content.", {
      url,
      upstreamStatus: response.status,
      details: bodyText.slice(0, 500)
    });
  }
}

export function core(path, params, options) {
  return fetchJson(buildUrl(CORE_BASE, path, params), options);
}

export function site(path, params, options) {
  return fetchJson(buildUrl(SITE_BASE, path, params), options);
}

export function web(path, params, options) {
  return fetchJson(buildUrl(WEB_BASE, path, params), options);
}

export async function followRef(ref, options) {
  if (!ref) return null;
  return fetchJson(withRegion(ref.replace("http://", "https://")), options);
}
