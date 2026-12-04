# Deploying the dashboard on AWS Lightsail

The dashboard runs as a static build on a Lightsail box, while `/api/*` is
reverse-proxied over **Tailscale to the Termux phone** (`100.110.26.16:7374`).
That split exists because Stake (behind Cloudflare) rejects bets from AWS
datacenter IPs, so the live API must stay on a residential connection.

> Inventory, recovery scenarios, failure table and the QA checklist live in
> [`docs/RUNBOOK.md`](../../docs/RUNBOOK.md). This page is the step-by-step
> deploy guide.

The phone was chosen over the home PC because it can stay up 24/7 without
leaving a desktop running. It shares the home WAN IP, so LIVE behaves exactly
as it did on the PC.

## What exists

| Piece | Value |
|---|---|
| Instance | `dice-lab`, Lightsail `micro_3_2` (1 GB / 2 vCPU / 40 GB), Ubuntu 24.04, `ap-southeast-2a` |
| Static IP | `dice-lab-ip` → `32.236.222.3` |
| URL | <https://32-236-222-3.sslip.io> |
| TLS | Caddy, automatic (sslip.io maps the dashed IP to the real one) |
| Web root | `/var/www/dice` (built `frontend/dist`) |
| API | Caddy `handle /api/*` → `reverse_proxy 100.110.26.16:7374` (Termux phone over Tailscale) |
| SSH | `ssh -i ~/.ssh/dice-lab-key.pem ubuntu@32.236.222.3` |
| Region | `ap-southeast-2` |

The box still has a `dice-api` systemd unit. It may show `active`; it is
**unused** because Caddy proxies `/api/*` to the phone. Do not "fix" `/api` by
starting it, and do not point Caddy at `127.0.0.1:7374`.

## The API host: Termux phone

| Piece | Value |
|---|---|
| Tailscale IP | `100.110.26.16` |
| SSH | `ssh -p 8022 -i ~/.ssh/dice-termux u0_a331@100.110.26.16` |
| App root | `~/dice-lab` (`dice-dashboard/backend/live_api.py`, `lib/stake_api.py`, `config/fusion.env`) |
| Config (SSOT for LIVE) | `~/dice-lab/config/fusion.env` |
| Service | runit via `termux-services`: `$PREFIX/var/service/dice-api` |
| Logs | `~/dice-lab/logs/service/current` (svlogd, timestamped) |
| Health | `curl -s http://100.110.26.16:7374/api/health` |

Python deps are pinned for Android: **FastAPI 0.115.6 + pydantic 1.10.27 +
uvicorn 0.52.4** (pure wheels, Python 3.14.x). FastAPI ≥ 0.120 needs pydantic v2,
which has no Termux wheel and would have to compile pydantic-core from Rust.

### Control the service on the phone

```bash
ssh -p 8022 -i ~/.ssh/dice-termux u0_a331@100.110.26.16
export SVDIR="$PREFIX/var/service"   # non-login SSH shells need this
sv status dice-api                   # run: dice-api: (pid N) ...
sv down dice-api && sv up dice-api   # restart
tail -f ~/dice-lab/logs/service/current
```

`sv up` restarts it automatically if the process dies. After a phone reboot,
services come back when Termux is opened; install **Termux:Boot** (F-Droid) to
make `~/.termux/boot/10-dice-lab.sh` start it with zero taps.

Push new code from the PC (no git needed on the phone):

```bash
bash dice-dashboard/deploy/termux-sync.sh
```

### Android settings that actually matter

| Setting | Value | Why |
|---|---|---|
| Battery for Termux | **Unrestricted** | Android otherwise freezes/kills the process when the screen is off |
| Tailscale | **Always-on VPN** | `100.110.26.16` must stay reachable from Lightsail |
| Charger | plugged in | 24/7 uptime |
| Wi-Fi | home network preferred | Stake must see the residential IP (`27.130.185.58` on this connection) |

Keep the phone on the same WAN as the PC if you care that Stake sees a
consistent residential IP.

### Rebuild the phone from scratch

Use this if the phone is replaced or Termux is wiped:

```bash
pkg update && pkg upgrade -y
pkg install -y python openssh termux-services tar curl
# pydantic v2 has no Android wheel; pin v1 + a FastAPI that supports it
pip install --only-binary=:all: "fastapi==0.115.6" "pydantic==1.*" "uvicorn==0.52.4"
python -c "from fastapi import FastAPI; from pydantic import BaseModel; print('ok')"
```

Then from the PC:

```bash
# one-time: deps + runit service + boot hook (idempotent)
ssh -p 8022 -i ~/.ssh/dice-termux u0_a331@100.110.26.16 'bash -s' \
    < dice-dashboard/deploy/termux-setup.sh

# code + config seed (config only if missing), then restart
bash dice-dashboard/deploy/termux-sync.sh --config
```

`termux-setup.sh` writes `$PREFIX/var/service/dice-api/{run,log/run}`,
`sv-enable`s the service and creates the Termux:Boot hook. `termux-sync.sh`
only copies code/restarts, and never overwrites the phone's config. Both are
idempotent — re-running never duplicates the service.

### Caddyfile (the `/api` block)

`/etc/caddy/Caddyfile` on the Lightsail box:

```caddyfile
32-236-222-3.sslip.io {
    root * /var/www/dice
    encode gzip

    handle /api/* {
        reverse_proxy 100.110.26.16:7374
    }

    handle {
        try_files {path} /index.html
        file_server
    }
}
```

Apply: `sudo caddy validate --config /etc/caddy/Caddyfile && sudo systemctl reload caddy`.
Changing the Tailscale IP means one `sed` + reload.

### Back up the phone config

`config/fusion.env` on the phone is the only copy the deployed site writes to.
Pull it back to the PC occasionally (or before swapping phones):

```bash
scp -P 8022 -i ~/.ssh/dice-termux \
  u0_a331@100.110.26.16:~/dice-lab/config/fusion.env \
  config/fusion.env.phone-$(date +%Y%m%d)
```

Never commit that copy — it can contain a live `STAKE_API_KEY`.

## Deploy the frontend (normal update)

```bash
cd dice-dashboard/frontend && npm run build
ssh -i ~/.ssh/dice-lab-key.pem ubuntu@32.236.222.3 \
  "sudo tar czf /var/backups/dice-web-$(date +%Y%m%d-%H%M%S).tgz -C /var/www dice"
ssh -i ~/.ssh/dice-lab-key.pem ubuntu@32.236.222.3 \
  "rm -rf /var/www/dice/assets /var/www/dice/index.html"
scp -r -i ~/.ssh/dice-lab-key.pem frontend/dist/. ubuntu@32.236.222.3:/var/www/dice/
```

Verify the new bundle is live:

```bash
curl -s https://32-236-222-3.sslip.io/ | grep -o 'assets/index-[^"]*\.js'
```

Rollback: `sudo tar xzf /var/backups/dice-web-<stamp>.tgz -C /var/www`.

## Start the API at home (legacy)

The deployed site no longer depends on this PC — `/api/*` goes to the Termux
phone. These steps are only for running a **local** copy against
`localhost:3000`:

- **CLI:** `stakeapi` (or `stake-api`) — SSOT alias → `dice-dashboard/start-live-api.sh`
- **Manual:**

```powershell
python dice-dashboard\backend\live_api.py
```

Bind it to the Tailscale address only if you deliberately want the deployed
site to use this PC again:

```powershell
$env:DASHBOARD_API_HOST = "100.69.181.45"   # Tailscale IP of this PC
python dice-dashboard\backend\live_api.py
```

Check the chain:

```bash
curl -s -o /dev/null -w '%{http_code}\n' http://100.110.26.16:7374/api/health
curl -s -o /dev/null -w '%{http_code}\n' https://32-236-222-3.sslip.io/api/health
```

Both must be `200`. If the first is `000`, the phone is asleep, the runit
service is down, or Tailscale is off on the phone. If the first is `200` and the
second is `502`, Caddy is pointing at the wrong Tailscale IP
(`sudo cat /etc/caddy/Caddyfile`).

## Do NOT run publish.sh / lightsail-setup.sh anymore

`deploy/lightsail-setup.sh` was written for the old design (API on the box). It:

- rewrites `/etc/caddy/Caddyfile` with basic auth and a **local** `127.0.0.1:7374`
  proxy, which removes the Tailscale proxy;
- starts a box-local `dice-api` whose Stake calls are blocked by Cloudflare;
- resets the git checkout, throwing away any server-side edit.

Use the frontend-only steps above. If the Caddyfile is ever clobbered, restore
the `handle /api/*` block that proxies to `100.110.26.16:7374`.

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| Public `/api/*` returns **502** | phone asleep, Termux killed, runit down, Tailscale off | open Termux → `~/dice-lab/start-api.sh`; check `sv status dice-api`; check Tailscale |
| Public 502 but `curl http://100.110.26.16:7374/api/health` is 200 | Caddy target wrong | `sudo grep reverse_proxy /etc/caddy/Caddyfile` → must be `100.110.26.16:7374`; `sudo systemctl reload caddy` |
| `sv: unable to change to service directory` | `SVDIR` not set in a non-login SSH shell | `export SVDIR="$PREFIX/var/service"` |
| Edited `run` file has no effect | `sv up` does not restart a running service | `sv restart dice-api` |
| Dashboard still shows old values | browser cache while `/api` was down | fix the API, then press **⟳ fusion.env** |
| Fusion edit snaps back | `POST /api/fusion/config` failed | check the red status line; test the endpoint with `curl` |
| `git push` says `remote: fatal error in commit_refs_rules` | GitHub's rule engine failed (≈ HTTP 500), **not** a rule violation | retry; diagnose with `gh api "repos/civenz-035/math-simulator/rulesets?includes_parents=true" --jq length` → `0` means server-side |
| `git push` says `GH013: Repository rule violations` | a real ruleset rule failed | fix commit message / author email, or add a bypass at <https://github.com/civenz-035/math-simulator/settings/rules> |

Note: `/opt/dice-lab` on the box is at an old HEAD (`2cccb70`) because deploys
are `scp`-based. `git reset --hard origin/master` there would replace the
deployed files with the old tree — don't do it without re-deploying.

## Security notes

- The Stake key is **never stored on either machine**: `live_api.py` takes
  `apiKey` from the request body and forgets it. The tracked
  `config/fusion.env` ships `STAKE_API_KEY` empty on purpose
  (`# leave empty: export … in your shell`).
- The site currently has **no basic auth**. Anyone with the URL can load the
  dashboard and call `/api/fusion/config`; placing a real bet still needs a
  valid Stake key. Re-add `basic_auth { ... }` in the Caddyfile if that is not
  acceptable.
- SSH to the phone is key-only (`~/.ssh/dice-termux`), port 8022, reachable
  only inside the Tailscale tailnet.
- The phone binds `0.0.0.0:7374`, so it is also reachable on the home LAN. No
  router port-forward exists; Caddy reaches it over Tailscale.
- Ports open in Lightsail: 22 (SSH, key only), 80 + 443. The API port is not
  exposed there at all.

## Cost and teardown

- `micro_3_2` = **$7/month** (credits while they last).
- Stop spending:
  `aws lightsail delete-instance --instance-name dice-lab --region ap-southeast-2`
  then `aws lightsail release-static-ip --static-ip-name dice-lab-ip --region ap-southeast-2`.

## History

- The old `dice-lab-01` / `16.176.110.229` box and the `deploy/publish.sh` flow
  are retired.
- Amplify (`master.dch8ar6k6umqb.amplifyapp.com`) is retired — the domain no
  longer resolves.
- **2026-12-04** — `/api/*` moved from the home PC (`100.69.181.45`) to the
  Termux phone (`100.110.26.16`); the PC no longer has to stay on. Caddy target
  switched, `dice-api` runs under runit, and the Fusion tab now persists edits
  to the phone's `config/fusion.env`.
