import { resolve } from 'node:path';

const DEFAULT_PORT = 4000;

function resolvePort(): number {
  const parsed = parseInt(process.env.PORT || '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_PORT;
}

/** This service's own base URL, derived from PORT when API_URL is unset. */
function resolveApiUrl(): string {
  return process.env.API_URL || `http://localhost:${resolvePort()}`;
}

export const appConfig = () => ({
  site: { profile: process.env.SITE_PROFILE || 'mdtbbs' },
  app: {
    port: resolvePort(),
    env: process.env.NODE_ENV || 'development',
    frontendUrl: process.env.FRONTEND_URL || 'http://localhost:3000',
    apiUrl: resolveApiUrl(),
    internalApiKey: process.env.FORUM_INTERNAL_API_KEY || '',
  },
  mysql: {
    host: process.env.MYSQL_HOST || 'localhost',
    port: parseInt(process.env.MYSQL_PORT || '3306', 10),
    user: process.env.MYSQL_USER || 'root',
    password: process.env.MYSQL_PASSWORD || '',
    // `mindfourm`, matching the repository's spelling — this is the database that
    // actually exists. Defaulting to `mindforum` meant a deployment without an
    // explicit MYSQL_DATABASE connected to a database that had never been created.
    database: process.env.MYSQL_DATABASE || 'mindfourm',
  },
  redis: {
    host: process.env.REDIS_HOST || 'localhost',
    port: parseInt(process.env.REDIS_PORT || '6379', 10),
    password: process.env.REDIS_PASSWORD || undefined,
    db: parseInt(process.env.REDIS_DB || '0', 10),
  },
  mindauth: {
    baseUrl: process.env.MINDAUTH_URL || 'http://localhost:4001',
    clientId: process.env.MINDAUTH_CLIENT_ID || 'forum',
    clientSecret: process.env.MINDAUTH_CLIENT_SECRET || '',
    // First-party Android native authorization codes are exchanged only by this
    // backend.  This is intentionally separate from the browser OAuth client.
    nativeClientId: process.env.MINDAUTH_NATIVE_CLIENT_ID || 'mdtbbs_android',
    nativeExchangeSecret: process.env.MINDAUTH_NATIVE_EXCHANGE_SECRET || '',
    // Derived from this service's own base URL rather than a fixed default. A
    // hardcoded `http://localhost:4000/...` fallback silently contradicted
    // deployments running on another port (this one uses 4500), producing a
    // redirect_uri MindAuth rejects during the token exchange.
    callbackUrl: process.env.MINDAUTH_CALLBACK_URL || `${resolveApiUrl()}/api/auth/callback`,
  },
  easymanager: {
    enabled: process.env.EASYMANAGER_ENABLED === 'true',
    baseUrl: process.env.EASYMANAGER_URL || 'http://localhost:5001',
    apiKey: process.env.EASYMANAGER_API_KEY || '',
  },
  mfl: {
    baseUrl: process.env.MFL_BASE_URL || '',
    apiKey: process.env.MFL_API_KEY || '',
  },
  res: {
    enabled: process.env.RES_ENABLED === 'true',
    baseUrl: (process.env.RES_BASE_URL || 'https://res.mdtbbs.cn').replace(/\/+$/, ''),
    apiKey: process.env.RES_API_KEY || '',
    requestTimeoutMs: parsePositiveInt(process.env.RES_REQUEST_TIMEOUT_MS, 10_000),
    uploadTimeoutMs: parsePositiveInt(process.env.RES_UPLOAD_TIMEOUT_MS, 120_000),
    downloadTimeoutMs: parsePositiveInt(process.env.RES_DOWNLOAD_TIMEOUT_MS, 300_000),
    // Circuit breaker around the dependency. Without it a RES that is merely slow
    // makes every resource request wait out the timeout and answer 503, while the
    // frontend multiplies each of those reads by its own retry count.
    circuitFailureThreshold: parsePositiveInt(process.env.RES_CIRCUIT_FAILURE_THRESHOLD, 3),
    circuitCooldownMs: parsePositiveInt(process.env.RES_CIRCUIT_COOLDOWN_MS, 15_000),
  },
  automation: {
    apiKey: process.env.FORUM_API_KEY || '',
  },
  lanlink: {
    enabled: process.env.LANLINK_ENABLED === 'true',
    baseUrl: process.env.LANLINK_URL || '',
    // Legacy quick-code compatibility surface. Off by default: the OAuth
    // `resolve` path replaces it. When a deployment opts in, codes are
    // short-lived (quickCodeTtlSeconds) and single-use by default; existing
    // codes issued before the lifetime migration are expired, not grandfathered.
    legacyQuickCodeEnabled: process.env.LANLINK_LEGACY_QUICK_CODE_ENABLED === 'true',
    quickCodeTtlSeconds: parsePositiveInt(process.env.LANLINK_QUICK_CODE_TTL_SECONDS, 600),
  },
  multiplayer: {
    relayCredentialSecret: process.env.MULTIPLAYER_RELAY_CREDENTIAL_SECRET || '',
    relayMachineCredential: process.env.MULTIPLAYER_RELAY_MACHINE_CREDENTIAL || '',
    relayAgentIds: process.env.MULTIPLAYER_RELAY_AGENT_IDS || '',
  },
  downloads: {
    // Server-side salt hashing download actor keys before they enter persisted
    // dedup keys. Dedicated DOWNLOAD_ACTOR_SALT wins; the already-required
    // MOBILE_AUTH_REFRESH_HMAC_SECRET is the backward-compatible fallback.
    actorSalt: process.env.DOWNLOAD_ACTOR_SALT?.trim() || process.env.MOBILE_AUTH_REFRESH_HMAC_SECRET?.trim() || '',
  },
  cloudSaves: {
    maxBytesPerUser: parsePositiveInt(process.env.CLOUD_SAVES_MAX_BYTES_PER_USER, 524288000),
    maxFileBytes: parsePositiveInt(process.env.CLOUD_SAVES_MAX_FILE_BYTES, 52428800),
    maxSlots: parsePositiveInt(process.env.CLOUD_SAVES_MAX_SLOTS, 100),
    maxHistoryPerSlot: parsePositiveInt(process.env.CLOUD_SAVES_MAX_HISTORY_PER_SLOT, 20),
    retentionDays: parsePositiveInt(process.env.CLOUD_SAVES_RETENTION_DAYS, 90),
    gcGraceHours: parsePositiveInt(process.env.CLOUD_SAVES_GC_GRACE_HOURS, 24),
    uploadSessionMinutes: parsePositiveInt(process.env.CLOUD_SAVES_UPLOAD_SESSION_MINUTES, 10),
    maxMods: parsePositiveInt(process.env.CLOUD_SAVES_MAX_MODS, 100),
    maxManifestBytes: parsePositiveInt(process.env.CLOUD_SAVES_MAX_MANIFEST_BYTES, 16384),
    // File-level delta manifests are much larger than the mods list; keep the
    // two limits separate so tuning one cannot silently cap the other.
    fileManifestMaxBytes: parsePositiveInt(process.env.CLOUD_SAVES_FILE_MANIFEST_MAX_BYTES, 1048576),
    maxManifestFiles: parsePositiveInt(process.env.CLOUD_SAVES_MAX_MANIFEST_FILES, 5000),
    blobUploadMinutes: parsePositiveInt(process.env.CLOUD_SAVES_BLOB_UPLOAD_MINUTES, 10),
    storagePath: process.env.CLOUD_SAVES_STORAGE_PATH || resolve(process.cwd(), 'storage', 'cloud-saves'),
  },
  timelapse: {
    storagePath: process.env.TIMELAPSE_STORAGE_PATH || resolve(process.cwd(), 'storage', 'timelapses'),
    // Worker 与控制面共享的 HMAC 密钥；未配置时内部回调接口拒绝所有请求。
    workerSecret: process.env.TIMELAPSE_WORKER_SECRET || '',
    maxSourceBytes: parsePositiveInt(process.env.TIMELAPSE_MAX_SOURCE_BYTES, 26214400),
    internalUrlTtlSeconds: parsePositiveInt(process.env.TIMELAPSE_INTERNAL_URL_TTL_SECONDS, 3600),
  },
  forge: {
    baseUrl: process.env.MDT_FORGE_URL || '',
    apiKey: process.env.MDT_FORGE_API_KEY || '',
  },
  session: {
    maxAge: 30 * 24 * 60 * 60 * 1000, // 30 days
  },
  mobileAuth: {
    issuer: process.env.MOBILE_AUTH_ISSUER || resolveApiUrl(), audience: 'android',
    jwtSecret: process.env.MOBILE_AUTH_JWT_SECRET || '',
    refreshHmacSecret: process.env.MOBILE_AUTH_REFRESH_HMAC_SECRET || '',
  },
  communityChallenge: {
    provider: process.env.COMMUNITY_CHALLENGE_PROVIDER || 'disabled',
    ticketTtlSeconds: parseInt(process.env.COMMUNITY_CHALLENGE_TICKET_TTL_SECONDS || '180', 10),
    turnstile: {
      siteKey: process.env.COMMUNITY_CHALLENGE_TURNSTILE_SITE_KEY || '',
      secretKey: process.env.COMMUNITY_CHALLENGE_TURNSTILE_SECRET_KEY || '',
    },
    hcaptcha: {
      siteKey: process.env.COMMUNITY_CHALLENGE_HCAPTCHA_SITE_KEY || '',
      secretKey: process.env.COMMUNITY_CHALLENGE_HCAPTCHA_SECRET_KEY || '',
    },
  },
});

function parsePositiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}

/**
 * Shared key for trusted server-side callers (the Next.js frontend).
 *
 * Read from the environment rather than injected so bootstrap-time routes that are
 * registered outside the DI container can apply the same trust decision as the
 * global guards.
 */
export function getInternalApiKey(): string {
  return process.env.FORUM_INTERNAL_API_KEY || '';
}
