import 'dotenv/config';

function num(v: string | undefined, d: number) {
  const n = Number(v);
  return Number.isFinite(n) && v !== undefined && v !== '' ? n : d;
}

const isProd = process.env.NODE_ENV === 'production';

/** Secrets: placeholders ("change-me…") are replaced by dev-only defaults; production must set real values. */
function secret(name: string, devDefault: string) {
  const v = process.env[name];
  if (!v || v.startsWith('change-me')) {
    if (isProd) throw new Error(`${name} must be set in production`);
    return devDefault;
  }
  return v;
}

export const config = {
  isProd,
  port: num(process.env.PORT, 4100),
  apiPrefix: (process.env.API_PREFIX ?? '/api/v1').replace(/^\/+|\/+$/g, ''),
  corsOrigins: (process.env.CORS_ORIGINS ?? 'http://localhost:3100,http://localhost:8098')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  publicBaseUrl: (process.env.PUBLIC_BASE_URL ?? 'http://localhost:4100').replace(/\/+$/, ''),
  version: process.env.npm_package_version ?? '0.1.0',

  jwtAccessSecret: secret('JWT_ACCESS_SECRET', 'dev-access-secret-qcut'),
  jwtRefreshSecret: secret('JWT_REFRESH_SECRET', 'dev-refresh-secret-qcut'),
  jwtSignupSecret: secret('JWT_SIGNUP_SECRET', 'dev-signup-secret-qcut'),
  accessTtlSeconds: num(process.env.ACCESS_TOKEN_TTL_SECONDS, 900),
  refreshIdleDays: num(process.env.REFRESH_TOKEN_IDLE_DAYS, 360),
  adminIdleMinutes: num(process.env.ADMIN_SESSION_IDLE_MINUTES, 30),
  /** Echo OTP / TOTP codes in responses. Never in production. */
  otpDevEcho: !isProd && process.env.OTP_DEV_ECHO === 'true',
  piiHashKey: secret('PII_HASH_KEY', 'dev-pii-hash-key-qcut'),
  ownerPinTokenTtlSeconds: num(process.env.OWNER_PIN_TOKEN_TTL_SECONDS, 300),

  smsProvider: process.env.SMS_PROVIDER ?? 'console',
  whatsappProvider: process.env.WHATSAPP_PROVIDER ?? 'console',
  smsRetrieverAppHash: process.env.SMS_RETRIEVER_APP_HASH ?? '',
  pushProvider: process.env.PUSH_PROVIDER ?? 'console',
  /** Firebase service account (JSON string or a path to the .json file) for FCM HTTP v1. */
  fcmServiceAccountJson: process.env.FCM_SERVICE_ACCOUNT_JSON ?? '',

  storageDriver: process.env.STORAGE_DRIVER ?? 'local',
  storageDir: process.env.STORAGE_DIR ?? './uploads',

  sealedLogKey: secret('SEALED_LOG_KEY', 'dev-sealed-log-key-qcut'),
  sealedLogKeyId: process.env.SEALED_LOG_KEY_ID ?? 'dev-1',

  jobsEnabled: process.env.JOBS_ENABLED !== 'false',
  sweeperEnabled: process.env.SWEEPER_ENABLED !== 'false',
  sweeperIntervalMs: num(process.env.SWEEPER_INTERVAL_MS, 5000),
  redisUrl: process.env.REDIS_URL ?? '',
};
