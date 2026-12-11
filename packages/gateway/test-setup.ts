// Loaded before every test file (see bunfig.toml): fixed env so config parsing is deterministic.
Bun.env.OIDC_ISSUER = 'https://idp.test/application/o/app/';
Bun.env.OIDC_CLIENT_ID = 'client-1';
Bun.env.OIDC_CLIENT_SECRET = 'secret-1';
Bun.env.OIDC_REDIRECT_URI = 'http://localhost:5173/api/auth/callback';
Bun.env.SESSION_SECRET = 'x'.repeat(40);
Bun.env.OPENFGA_API_URL = 'http://openfga.test:8080';
Bun.env.OPENFGA_API_TOKEN = 'env-token';
Bun.env.LOG_LEVEL = 'fatal';
