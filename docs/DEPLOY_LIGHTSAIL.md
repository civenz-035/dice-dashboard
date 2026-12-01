# Deploying the dashboard on AWS Lightsail

The Amplify site (`master.dch8ar6k6umqb.amplifyapp.com`) is a static build: it can
run simulations but has no backend, so LIVE is disabled there. This box runs the
whole app — static build **and** the FastAPI live API — behind one HTTPS origin,
so LIVE works from a phone.

## What exists

| Piece | Value |
|---|---|
| Instance | `dice-lab-01`, Lightsail `micro_3_2` (1 GB / 2 vCPU / 40 GB), Ubuntu 24.04, `ap-southeast-2a` |
| Static IP | `16.176.110.229` |
| URL | <https://16-176-110-229.sslip.io> |
| Login | HTTP basic auth, user `joe` — password in `/etc/dice-lab/credentials` on the box |
| TLS | Caddy, automatic (Let's Encrypt → ZeroSSL fallback), renews itself |
| API | `uvicorn` on `127.0.0.1:7374`, systemd unit `dice-api`, reachable only through Caddy |
| Web root | `/var/www/dice` (built `frontend/dist`) |
| Code | `/opt/dice-lab` (shallow clone of `master`) |

`16-176-110-229.sslip.io` is a public wildcard DNS that maps `a-b-c-d.sslip.io` to
`a.b.c.d`, so the box gets a real certificate without owning a domain.

## Why not just expose the API on Amplify

- Amplify serves static files only; there is no `/api` to proxy.
- Calling `http://<ip>:7374` from an `https://` page is blocked as mixed content,
  and sending the Stake key over plain HTTP is not acceptable.

Serving both from the same origin removes CORS and mixed-content problems
entirely.

## Security model

- The Stake key is **never stored on the server**. `live_api.py` takes `apiKey`
  from each request body, uses it, and forgets it. Compromising the box does not
  give access to the Stake account.
- The site and `/api` sit behind one basic-auth password, so it is not a public
  endpoint for strangers to hammer.
- Ports open in Lightsail: 22 (SSH, key only), 80 + 443 (Caddy). Port 7374 is
  not exposed.
- Rotate the password by re-running the setup with a new one (see below).

## Deploy / update

One command from the repo root:

```bash
cd dice-dashboard
HOST=16.176.110.229 DOMAIN=16-176-110-229.sslip.io ./deploy/publish.sh
```

It builds the frontend, uploads `dist/`, then runs `deploy/lightsail-setup.sh`
on the box, which pulls `master`, reinstalls backend requirements, restarts
`dice-api` and reloads Caddy.

`lightsail-setup.sh` is idempotent and reuses the stored password when none is
passed.

## Change the password

```bash
ssh -i ~/.ssh/dice-lab.pem ubuntu@16.176.110.229 \
  "sudo /tmp/lightsail-setup.sh 16-176-110-229.sslip.io joe 'NEW-PASSWORD'"
```

## Troubleshooting

| Symptom | Check |
|---|---|
| `502` on `/api/*` | `ssh ... "systemctl status dice-api; journalctl -u dice-api -n 50"` |
| `401` everywhere | wrong password; `sudo cat /etc/dice-lab/credentials` on the box |
| Certificate error | `journalctl -u caddy -n 50`; port 80 must stay open for ACME |
| Site shows old build | re-run `publish.sh`; the upload replaces `/var/www/dice` |
| Out of memory during `pip install` | swap file at `/swapfile` should be active (`swapon --show`) |

## Known limitation: Stake blocks datacenter IPs

`stake.bz` sits behind Cloudflare. Requests from the Lightsail box get a
`403 "Just a moment..."` challenge **regardless of headers, User-Agent, or
`curl_cffi` Chrome impersonation** — Cloudflare scores AWS datacenter ranges as
bots. Tested with three different static IPs in `ap-southeast-2`: all 403. From a
home/residential connection the same request returns `200`.

Consequences:

- `POST /api/fusion/live/*` on this box reaches the backend but Stake rejects it.
  The UI reports `Stake rejection (403). Please verify your STAKE_API_KEY` — the
  key is usually fine, the **IP** is the problem.
- Simulations are unaffected (all math runs in the browser).
- To bet for real, the request must leave from a residential IP: run the backend
  at home (`start.ps1`) and use <http://localhost:3000>, or point this box's
  `/api/*` at the home machine over a private tunnel (Tailscale) so the phone can
  use one stable HTTPS URL.

## Cost and teardown

- `micro_3_2` = **$7/month**, covered by AWS credits while they last.
- Static IP is free while attached to a running instance; detach it and it bills.
- Stop spending: `aws lightsail delete-instance --instance-name dice-lab-01 --region ap-southeast-2`
  then `aws lightsail release-static-ip --static-ip-name dice-lab-ip --region ap-southeast-2`.
