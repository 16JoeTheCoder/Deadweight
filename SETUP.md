# Deadweight — Setup & Deployment

## Local Run

From the repo root:

```bash
npm install      # runs postinstall -> installs client dependencies
npm run dev      # starts Vite at http://localhost:5173 (?webgl forces WebGL2)
```

Other root scripts:

```bash
npm run typecheck   # tsc --noEmit in client/
npm run build       # builds client/dist/
```

---

## Agentic Deployment

Both targets deploy the static build in `client/dist/`. Run `npm install && npm run typecheck && npm run build` first. Do not commit secrets, `wrangler.toml`/`wrangler.jsonc`, `firebase.json`, or `.firebaserc` if they contain environment-specific IDs or credentials.

### Cloudflare (Workers Static Assets)

Required env vars:
- `CLOUDFLARE_API_TOKEN` (scoped with Workers Scripts Edit)
- `CLOUDFLARE_ACCOUNT_ID`

Non-interactive deploy (no `wrangler login`, no prompts):

```bash
export CLOUDFLARE_API_TOKEN="<secret>"
export CLOUDFLARE_ACCOUNT_ID="<account-id>"

npm run build

npx --yes wrangler@latest deploy \
  --name "<worker-name>" \
  --assets client/dist \
  --compatibility-date 2026-01-01 \
  --no-bundle
```

Optional SPA fallback (only if client routes are added later): write a temporary `wrangler.jsonc` outside git or pass `--assets client/dist` with `"not_found_handling": "single-page-application"`.

Verify after deploy:
1. Command exits 0 and prints the `*.workers.dev` URL (or custom route).
2. `curl -sfI "<deployed-url>"` returns HTTP `200` with `content-type: text/html`.
3. `curl -sfI "<deployed-url>/assets/<hashed-js-from-client/dist/assets>"` returns `200`.
4. Confirm Havok `.wasm` asset returns `200` with `application/wasm` if served separately.
5. Open `<deployed-url>?webgl` in headless browser and verify zero console errors and canvas renders.

### Firebase (Hosting)

Required env vars (set **one** auth method):
- `GOOGLE_APPLICATION_CREDENTIALS` pointing to a service-account JSON key file (preferred for CI/agents), **or**
- `FIREBASE_TOKEN` (legacy CI token)

Never run `firebase init` (it is interactive). Write `.firebaserc` and `firebase.json` by hand in the repo root (or a deploy scratch dir pointing at `client/dist`), then deploy with `--non-interactive`:

```bash
cat > .firebaserc <<'EOF'
{
  "projects": {
    "default": "<firebase-project-id>"
  }
}
EOF

cat > firebase.json <<'EOF'
{
  "hosting": {
    "public": "client/dist",
    "ignore": ["firebase.json", "**/.*", "**/node_modules/**"],
    "headers": [
      {
        "source": "**/*.wasm",
        "headers": [{ "key": "Content-Type", "value": "application/wasm" }]
      }
    ],
    "rewrites": [{ "source": "**", "destination": "/index.html" }]
  }
}
EOF

npm run build

npx --yes firebase-tools@latest deploy \
  --only hosting \
  --project "<firebase-project-id>" \
  --non-interactive
```

Remove `.firebaserc` and `firebase.json` afterward if they should not stay in the working tree.

Verify after deploy:
1. Command exits 0 and prints the Hosting URL (`https://<project-id>.web.app`).
2. `curl -sfI "https://<project-id>.web.app"` returns HTTP `200` with `content-type: text/html`.
3. `curl -sfI "https://<project-id>.web.app/assets/<hashed-js-from-client/dist/assets>"` returns `200`.
4. Open `https://<project-id>.web.app?webgl` in headless browser and verify zero console errors and canvas renders.
