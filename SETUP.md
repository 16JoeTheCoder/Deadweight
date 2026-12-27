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
npm run typecheck   # shared/, client/ and server/
npm run build       # builds client/dist/
npm run serve       # room server on http://localhost:2567, also hands out client/dist (build first)
npm run test:server # rooms with real sockets and six players, about 50 s
npm run size        # what a player downloads first, and what streams on the way (build first)
```

Playing with friends on your own computer: `npm run build`, then `npm run serve`, then open http://localhost:2567 in two tabs. `npm run dev` is enough for single player. Run `npm run serve` in a second terminal as well and the room buttons appear there too.

Address options: `?mode=open`, `?mode=range`, `?mode=yard`, `?mode=sandbox` or `?mode=skirmish` skips the menu; `?mode=open&road=7&trucks=2&trip=long` launches Open Road with seed 7, two forced trucks, and the 30 km Long trip; add `&track=europe` for the other track, `&dead=1` for **Dead Road** (zombies, horde piles, set pieces & abominations) or `&haul=1` for **The Long Haul** (endless road across 8 regions, 34 encounters, ultimates & The Giant); `&wave=5` starts a skirmish at a later wave; `?net=100,5` fakes 100 ms round trip and 5% loss; `?bots=8` is the load test. `window.__DW__` holds the test hooks (`client/src/debug.ts`).

`tools/build-questions.mjs` regenerates and second-pass verifies `client/public/data/questions.json` (3,330 questions across 10 subjects, 249 KB) used by mechanic repairs and overclock jobs. Normal builds use the checked-in file directly.

`tools/sculta/` rebuilds the grapple and gun models with `sculta-3d` (build-time only, GPL). Normal builds do not need it: `node tools/sculta/grapple.mjs`, `node tools/sculta/guns/build.mjs` (about 3 s).

`shared/train/` holds the offline training for squad tactics. It never runs in the game and is not needed for a build: `node shared/train/neat.ts human 45 4 out.json` (kind, generations, worker threads, result file; about an hour).

The simulation runs in a web worker. If a page policy (CSP) is ever added, it must allow `worker-src 'self'`.

---

## Agentic Deployment

**With friends: the room server below (Tencent Lighthouse, or any Linux box).** It also hands out the page, so nothing else is needed. The Cloudflare and Firebase targets after it carry the single player game only, unless the build points at a room server with `VITE_SERVER=https://<your-domain>` set for `npm run build`.

### Room server (Tencent Lighthouse, 2 cores, 2 GB)

One Node process: the page, the rooms, one thread per fight. It needs no database and no secrets. On disk it keeps one small file per room (code, names, the run, a hash of each seat's key; no addresses) and `keys.json` (HMAC-SHA256 signing keys auto-generated on first start for verifiable Save v6 envelopes; old keys are retained so older saves still verify) so that rooms survive a restart: in `$STATE_DIRECTORY` under systemd, else in `server/data/`, or wherever `DATA` points. Measured on a desktop: about 100 MB and 10 to 25% of one core per fight, plus 100 MB for itself, so 4 rooms (24 players) are the default limit. The Lighthouse machine itself has not been measured yet. Pick a region close to the players: every 100 ms of distance is felt.

Needed: SSH access as a user with sudo, ports 80 and 443 open **in the Lighthouse firewall as well as on the machine**, Node 22.18 or newer. For `https` a domain with an A record to the machine. In mainland China regions a domain must have an ICP filing; Hong Kong, Singapore and others need none.

```bash
# on the server
sudo apt-get update && sudo apt-get install -y git curl
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt-get install -y nodejs
sudo git clone https://github.com/16JoeTheCoder/Deadweight.git /opt/deadweight   # a private repository needs a read-only deploy key
cd /opt/deadweight && sudo npm ci && sudo npm run build

sudo tee /etc/systemd/system/deadweight.service >/dev/null <<'UNIT'
[Unit]
Description=Deadweight room server
After=network.target
[Service]
WorkingDirectory=/opt/deadweight
ExecStart=/usr/bin/node server/src/main.ts
Environment=PORT=2567 HOST=127.0.0.1 ROOMS=4 PROXY=1 NODE_ENV=production
DynamicUser=yes
Restart=always
RestartSec=2
MemoryMax=1500M
CPUWeight=100
CPUQuota=160%
NoNewPrivileges=yes
StateDirectory=deadweight
StateDirectoryMode=0700
TimeoutStopSec=90
ProtectSystem=strict
ProtectHome=yes
[Install]
WantedBy=multi-user.target
UNIT
sudo systemctl daemon-reload && sudo systemctl enable --now deadweight
```

**Stress test (one-command run on the Lighthouse box or desktop):**

```bash
cd /opt/deadweight && npm run stress -- 20 4   # 20 min per step across 1..4 Dead Road rooms (6 bots, 2 trucks, 60 zombies, piles, abomination)
```

Desktop baseline (quiet 12 × i5-10400F, 65 MB bare RSS, ~62 MB RSS per added room, 0 rooms broke; Lighthouse 2-core box still to be measured by Josef):

| Rooms | tick p50 ms | p99 mean | p99 worst 10 s | worst tick | CPU % | rss MB | heap MB/room | buffers MB | KB/s/player | max packet |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | 2.53 | 4.17 | 4.17 | 5.4 | 1 | 151 | 22 | 1 | 14.0 | 727 B |
| 2 | 1.85 | 3.58 | 4.30 | 8.5 | 3 | 217 | 30 | 1 | 14.1 | 741 B |
| 3 | 1.81 | 4.01 | 4.67 | 7.5 | 4 | 275 | 36 | 1 | 14.2 | 790 B |
| 4 | 1.92 | 3.96 | 4.95 | 7.6 | 5 | 338 | 31 | 1 | 14.3 | 757 B |

Final Slice 15 full-feature baseline (all slices 11–15 active, quiet 12 × i5-10400F, 65 MB bare RSS, 0 rooms broke; `keys.json` & `weekly.json` stored in `$STATE_DIRECTORY` / `state/`):

| Rooms | tick p50 ms | p99 mean | p99 worst 10 s | worst tick | CPU % | rss MB | heap MB/room | buffers MB | KB/s/player | max packet |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | 2.64 | 4.17 | 4.17 | 5.7 | 2 | 157 | 28 | 1 | 14.4 | 804 B |
| 2 | 2.04 | 4.10 | 4.71 | 9.4 | 3 | 218 | 34 | 1 | 14.5 | 791 B |
| 3 | 1.94 | 4.28 | 6.06 | 8.7 | 4 | 284 | 35 | 1 | 14.9 | 853 B |
| 4 | 1.89 | 4.10 | 4.76 | 8.7 | 5 | 348 | 35 | 1 | 14.9 | 810 B |

After Slice 17 (same machine saving power, so compare p50 and p99 with the tables above, not with a quiet desktop at full clock):

| Rooms | tick p50 ms | p99 mean | p99 worst 10 s | worst tick | CPU % | rss MB | KB/s/player | max packet |
|---|---|---|---|---|---|---|---|---|
| 1 | 2.10 | 5.25 | 6.47 | 11.5 | 6 | 179 | 15.1 | 839 B |
| 2 | 1.96 | 5.08 | 6.73 | 15.3 | 9 | 243 | 15.6 | 876 B |

To compare two versions of the code use `node server/test/stress/bench.ts 60 7`: it runs the same fight flat out, so a resting processor does not spoil it.

**Checks in real windows** (build the client first; about a minute each; they start and stop their own servers):

```bash
node tools/gates/two-windows.mjs --mode dead --track desert --rtt 100 --loss 5 --out /tmp/two
node tools/gates/night.mjs --track europe --low --out /tmp/night
```

`node tools/gates/hands.mjs --track desert` plays the jobs done by hand (a part falls off and is bolted back on) with real keys.

`tools/gates/inject.mjs` belongs to these checks only. Never load it into the real server.

**With a domain (do this):** Caddy fetches and renews the certificate by itself and passes the sockets through.

```bash
sudo apt-get install -y caddy    # not in the list on older systems: see caddyserver.com/docs/install
printf '%s\n' '<your-domain> {' '  reverse_proxy 127.0.0.1:2567' '}' | sudo tee /etc/caddy/Caddyfile
sudo systemctl reload caddy
```

Keep port 2567 closed in the firewall then (`HOST=127.0.0.1` closes it on the machine as well): `PROXY=1` trusts the address the proxy reports, and without a proxy in front anybody could make one up.

**Without a domain, to try it:** set `Environment=PORT=2567 ROOMS=2` (no `PROXY`, no `HOST`), open port 2567, and play at `http://<ip>:2567`. Names and codes then travel unencrypted.

Roadside models load while driving, from `/assets/stream/`; their names carry a version, so they may be cached for good. Players keep them in the browser's Cache Storage.

Settings: `PORT` (2567), `HOST` (all addresses), `ROOMS` (4 if unset; use 2 on the 2-core, 2 GB Lighthouse box), `PROXY=1` (behind a proxy only), `ORIGIN=https://<your-domain>` (refuse pages from elsewhere), `SITE` (another folder to hand out), `DATA` (folder for the rooms), `NOTICE` (max seconds to wait for rooms to reach a truck, lobby or checkpoint before a restart, default `600` = 10 min; keep `TimeoutStopSec` above it).

Update. On `SIGTERM`, the server waits until every occupied room is at a truck, lobby, or Open Road checkpoint (up to 10 minutes), warning players along the way, then flushes Save v3 state to disk and restarts cleanly under the same room codes. An interrupted trip resumes at the last checkpoint. Pages of an old build reload themselves automatically.

```bash
for i in $(seq 60); do curl -sf http://127.0.0.1:2567/health | grep -q '"playing":0' && break; sleep 10; done
cd /opt/deadweight && sudo git pull --ff-only && sudo npm ci && sudo npm run build && sudo systemctl restart deadweight
```

A server set up before Slice 7 needs the three lines `StateDirectory=deadweight`, `StateDirectoryMode=0700` and `TimeoutStopSec=90` added under `[Service]` in `/etc/systemd/system/deadweight.service`, then `sudo systemctl daemon-reload`.

Verify after deploy:
1. `systemctl is-active deadweight` prints `active`.
2. `curl -sf https://<your-domain>/health` returns JSON with `rooms`, `playing` (rooms in a fight), `people`, `tickMs` and `memoryMb`.
3. `curl -sfI https://<your-domain>/` and `/assets/guns/parts.glb` return `200`, and so does one file of `client/dist/assets/stream/`.
4. In a browser: `Create room` shows a code; a second browser on another network joins with it, readies up, and both see each other move. Zero console errors.
5. During a full room `tickMs` stays under 4 and `worstMs` under 16. If not, lower `ROOMS`.

### Static hosting (single player only)

Both targets below deploy the static build in `client/dist/`. It needs no server, database, environment variables or secrets. Run `npm install && npm run typecheck && npm test && npm run build` first. Do not commit secrets, `wrangler.toml`/`wrangler.jsonc`, `firebase.json`, or `.firebaserc` if they contain environment-specific IDs or credentials.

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
4. `curl -sfI "<deployed-url>/assets/body/soldiers.glb"`, `/assets/grapple/grapple.glb`, `/assets/guns/parts.glb`, `/assets/sfx/sfx.json` and one file of `client/dist/assets/stream/` return `200`.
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
4. The same asset files as in the Cloudflare list return `200`.
5. Open `https://<project-id>.web.app/?mode=skirmish` in a headless browser and make the same checks as step 5 of the Cloudflare list.
