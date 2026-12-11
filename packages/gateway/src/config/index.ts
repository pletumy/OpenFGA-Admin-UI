import { z } from 'zod';

const configSchema = z.object({
  nodeEnv: z.enum(['development', 'production', 'test']).default('development'),
  port: z.coerce.number().default(4000),
  corsOrigin: z.string().default('http://localhost:5173'),

  // OpenFGA defaults (can be overridden per-request)
  defaultOpenfgaUrl: z.string().optional(),

  // Security
  allowedStoreIds: z
    .string()
    .transform((s) => (s ? s.split(',') : []))
    .optional(),

  // Rate limiting
  rateLimitWindowMs: z.coerce.number().default(60000),
  rateLimitMaxRequests: z.coerce.number().default(100),

  // Login (OIDC / Authentik). Unset = auth disabled (legacy local mode).
  oidcIssuer: z.string().url().optional(),
  oidcClientId: z.string().min(1).optional(),
  oidcClientSecret: z.string().min(1).optional(),
  oidcRedirectUri: z.string().url().optional(),
  sessionSecret: z.string().min(32, 'SESSION_SECRET must be at least 32 characters').optional(),
  sessionTtlSeconds: z.coerce.number().default(8 * 60 * 60),
  loginAllowedEmailDomains: z
    .string()
    .transform((s) =>
      s
        .split(',')
        .map((d) => d.trim().toLowerCase())
        .filter(Boolean)
    )
    .optional(),

  // Fixed OpenFGA connection. Set = "env mode": the UI never sends URL or token.
  openfgaApiUrl: z.string().url().optional(),
  openfgaApiToken: z.string().optional(),

  // Read-only connection to the csops-portal database (user directory)
  appDatabaseUrl: z.string().optional(),

  // One-role-per-user rule
  roleType: z.string().default('role'),
  roleRelation: z.string().default('assignee'),

  // Logging
  logLevel: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
});

const parsed = configSchema.safeParse({
  nodeEnv: Bun.env.NODE_ENV,
  port: Bun.env.PORT,
  corsOrigin: Bun.env.CORS_ORIGIN,
  defaultOpenfgaUrl: Bun.env.DEFAULT_OPENFGA_URL,
  allowedStoreIds: Bun.env.ALLOWED_STORE_IDS,
  rateLimitWindowMs: Bun.env.RATE_LIMIT_WINDOW_MS,
  rateLimitMaxRequests: Bun.env.RATE_LIMIT_MAX_REQUESTS,
  logLevel: Bun.env.LOG_LEVEL,
  oidcIssuer: Bun.env.OIDC_ISSUER || undefined,
  oidcClientId: Bun.env.OIDC_CLIENT_ID || undefined,
  oidcClientSecret: Bun.env.OIDC_CLIENT_SECRET || undefined,
  oidcRedirectUri: Bun.env.OIDC_REDIRECT_URI || undefined,
  sessionSecret: Bun.env.SESSION_SECRET || undefined,
  sessionTtlSeconds: Bun.env.SESSION_TTL_SECONDS,
  loginAllowedEmailDomains: Bun.env.LOGIN_ALLOWED_EMAIL_DOMAINS || undefined,
  openfgaApiUrl: Bun.env.OPENFGA_API_URL || undefined,
  openfgaApiToken: Bun.env.OPENFGA_API_TOKEN || undefined,
  appDatabaseUrl: Bun.env.APP_DATABASE_URL || undefined,
  roleType: Bun.env.ROLE_TYPE,
  roleRelation: Bun.env.ROLE_RELATION,
});

if (!parsed.success) {
  console.error('❌ Invalid environment variables:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

// Cross-field rules: report the NAMES of missing variables, never their values.
const OIDC_VARS = {
  OIDC_ISSUER: parsed.data.oidcIssuer,
  OIDC_CLIENT_ID: parsed.data.oidcClientId,
  OIDC_CLIENT_SECRET: parsed.data.oidcClientSecret,
  OIDC_REDIRECT_URI: parsed.data.oidcRedirectUri,
  SESSION_SECRET: parsed.data.sessionSecret,
};
const oidcSet = Object.values(OIDC_VARS).some(Boolean);
const missing: string[] = oidcSet
  ? Object.entries(OIDC_VARS)
      .filter(([, v]) => !v)
      .map(([k]) => k)
  : [];
if (!oidcSet && (parsed.data.openfgaApiUrl || parsed.data.nodeEnv === 'production')) {
  // A fixed OpenFGA token, or a production gateway, must never be reachable without login.
  missing.push(...Object.keys(OIDC_VARS));
}
if (missing.length > 0) {
  console.error(`❌ Missing required environment variables: ${missing.join(', ')}`);
  process.exit(1);
}

export const config = {
  ...parsed.data,
  authEnabled: oidcSet,
  /** Env mode: the OpenFGA URL/token come from the environment, never from the browser. */
  envMode: !!parsed.data.openfgaApiUrl,
};
