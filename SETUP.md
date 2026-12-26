# Deadweight — Setup & Deployment

## Local Run

From the repo root:

```bash
npm install      # runs postinstall -> installs client dependencies
npm run dev      # starts Vite at http://localhost:5173 (needs WebGL2)
```

Other root scripts:

```bash
npm test            # simulation tests in Node, about 15 s (Node 22.18 or newer)
npm run typecheck   # shared/ and client/
npm run build       # builds client/dist/
```

Address options: `?mode=range`, `?mode=yard`, `?mode=sandbox` or `?mode=skirmish` skips the menu; `&wave=5` starts a skirmish at a later wave; `?net=100,5` fakes 100 ms round trip and 5% loss; `?bots=8` is the load test. `window.__DW__` holds the test hooks (`client/src/debug.ts`).

`tools/sculta/` rebuilds the grapple and gun models with `sculta-3d` (build-time only, GPL). Normal builds do not need it: `node tools/sculta/grapple.mjs`, `node tools/sculta/guns/build.mjs` (about 3 s).

`shared/train/` holds the offline training for squad tactics. It never runs in the game and is not needed for a build: `node shared/train/neat.ts human 45 4 out.json` (kind, generations, worker threads, result file; about an hour).

The simulation runs in a web worker. If a page policy (CSP) is ever added, it must allow `worker-src 'self'`.

---

## Agentic Deployment

Both targets deploy the static build in `client/dist/`. It is a static site: no server, database, environment variables or secrets in the build. Run `npm install && npm run typecheck && npm test && npm run build` first. Do not commit secrets, `wrangler.toml`/`wrangler.jsonc`, `firebase.json`, or `.firebaserc` if they contain environment-specific IDs or credentials.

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
4. `curl -sfI "<deployed-url>/assets/body/soldiers.glb"`, `/assets/grapple/grapple.glb`, `/assets/guns/parts.glb` and `/assets/sfx/sfx.json` return `200`.
5. Open `<deployed-url>/?mode=skirmish` in a headless browser with WebGL2 and verify zero console errors, that the canvas renders, and that `window.__DW__.game.session.ready` becomes true (this proves the worker file loaded).

### Firebase (Hosting)

Before running anything, state which Google account and Firebase project will be used. No project is recorded in this repo.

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
      { "source": "/assets/**", "headers": [{ "key": "Cache-Control", "value": "public, max-age=3600" }] }
    ]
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
4. The same four asset files as in the Cloudflare list return `200`.
5. Open `https://<project-id>.web.app/?mode=skirmish` in a headless browser and make the same checks as step 5 of the Cloudflare list.
