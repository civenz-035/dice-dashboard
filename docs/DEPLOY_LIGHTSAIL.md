# Deploying the dashboard on AWS Lightsail

The dashboard runs as a static build on a Lightsail box, while `/api/*` is
reverse-proxied over **Tailscale to the home PC**. That split exists because
Stake (behind Cloudflare) rejects bets from AWS datacenter IPs, so the live API
must stay on a residential connection.

## What exists

| Piece | Value |
|---|---|
| Instance | `dice-lab`, Lightsail `micro_3_2` (1 GB / 2 vCPU / 40 GB), Ubuntu 24.04, `ap-southeast-2a` |
| Static IP | `dice-lab-ip` → `32.236.222.3` |
| URL | <https://32-236-222-3.sslip.io> |
| TLS | Caddy, automatic (sslip.io maps the dashed IP to the real one) |
| Web root | `/var/www/dice` (built `frontend/dist`) |
| API | Caddy `handle /api/*` → `reverse_proxy 100.69.181.45:7374` (home PC over Tailscale) |
| SSH | `ssh -i ~/.ssh/dice-lab-key.pem ubuntu@32.236.222.3` |
| Region | `ap-southeast-2` |

`inactive (dead)` for `dice-api` on the box is **expected**: the box does not run
the FastAPI anymore. `/api` is served by the home PC.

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

## Start the API at home

`/api/*` reaches this PC only when uvicorn listens on the **Tailscale** address,
not just loopback. The easiest way is the launcher (it detects the Tailscale IP
automatically):

- **Double-click:** `Desktop\stake_api.bat`
- **CLI:** `stakeapi` (or `stake-api`) — SSOT alias → `dice-dashboard/start-live-api.sh`
- **Manual:**

```powershell
$env:DASHBOARD_API_HOST = "100.69.181.45"   # Tailscale IP of this PC
python dice-dashboard\backend\live_api.py
```

Override with `DASHBOARD_API_HOST` / `DASHBOARD_API_PORT` (e.g. bind
`127.0.0.1` for local-only). The default stays `127.0.0.1`, so nothing is
exposed on the LAN by accident.
Check the chain:

```bash
curl -s -o /dev/null -w '%{http_code}\n' http://100.69.181.45:7374/api/health
curl -s -o /dev/null -w '%{http_code}\n' https://32-236-222-3.sslip.io/api/health
```

Both must be `200`. If the first is `000`, the local process is bound to
loopback only, is stopped, or Windows Firewall blocks the Tailscale interface.
If the first is `200` and the second is `502`, Caddy is pointing at the wrong
Tailscale IP (`sudo cat /etc/caddy/Caddyfile`).

## Do NOT run publish.sh / lightsail-setup.sh anymore

`deploy/lightsail-setup.sh` was written for the old design (API on the box). It:

- rewrites `/etc/caddy/Caddyfile` with basic auth and a **local** `127.0.0.1:7374`
  proxy, which removes the Tailscale proxy;
- starts a box-local `dice-api` whose Stake calls are blocked by Cloudflare;
- resets the git checkout, throwing away any server-side edit.

Use the frontend-only steps above. If the Caddyfile is ever clobbered, restore
the `handle /api/*` block that proxies to `100.69.181.45:7374`.

## Security notes

- The Stake key is **never stored on either machine**: `live_api.py` takes
  `apiKey` from the request body and forgets it. The key in `config/fusion.env`
  is only read for the monitor/config endpoint and is never sent to the browser.
- The site currently has **no basic auth** (it was removed when the Tailscale
  proxy was added). Anyone with the URL can load the dashboard and call
  `/api/fusion/config`; placing a real bet still needs a valid Stake key.
  Re-add `basic_auth { ... }` in the Caddyfile if that is not acceptable.
- Ports open in Lightsail: 22 (SSH, key only), 80 + 443. The API port is not
  exposed; only Caddy reaches it, and only over Tailscale.

## Cost and teardown

- `micro_3_2` = **$7/month** (credits while they last).
- Stop spending:
  `aws lightsail delete-instance --instance-name dice-lab --region ap-southeast-2`
  then `aws lightsail release-static-ip --static-ip-name dice-lab-ip --region ap-southeast-2`.

## History

- The old `dice-lab-01` / `16.176.110.229` box and the
  `deploy/publish.sh` flow are retired.
- Amplify (`master.dch8ar6k6umqb.amplifyapp.com`) is a static-only copy without
  the API.
