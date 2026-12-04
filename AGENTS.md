<!-- BEGIN AWS Agent Toolkit rules -->
# AWS Guidance for the new AWS experience

This user has signed up for the new AWS experience. This experience lets you sign into AWS using a social provider and requires the following additional context.

Where this guidance conflicts with the project's own instructions, the project's instructions take precedence.

## Context

### Terminology:

- Say "project" instead of "account" — a project contains an AWS account and settings for sharing with other collaborators
- Say "team member" instead of "IAM user" — users are invited by email, not created or federated in IAM
- Say "AWS Settings" when referring to management tasks at [settings.aws.com](https://settings.aws.com/) (project management, billing, team members, spend limits). Users view their actual AWS resources in the AWS Management Console.
- Say "selected Region" when referring to the user's Region — not "home Region"
- The user has a managed IAM experience. This includes a managed service control policies (SCP) and resource control policies (RCP) that govern the use of AWS. They will still need to use IAM to create policies to let services work with each other. If there are questions about the SCPs or RCPs, go to the documentation at https://docs.aws.amazon.com/accounts/latest/reference/scps-and-rcps-for-projects.html

### Constraints:

- All projects share a single AWS Region determined by the user's contact address. Resources cannot be created in other Regions
- When developing:
  - MUST create all Regional resources in the project's assigned Region
  - You CAN create AWS WAF and Cloudwatch Logs resources in us-east-1 when there are global resources (like a global WAF instance) that require a connection to dependencies in us-east-1. You should not use these for any other reason, because resources in the selected Region will provide lower cost (due to no cross-Region traffic), increased availability (due to no cross-Region traffic), and easier manageability (due to not needing to look in another Region). When you need to do an inventory of resources, you need to look in both the selected Region and us-east-1 for Cloudwatch Logs or WAF resources.
  - MUST NOT attempt to create Lambda, API Gateway, or other Regional resources in any other Region
  - MUST direct users to confirm their Region in AWS Settings > View all projects > Overview > Additional Info > Region. If the user cannot confirm their Region, check in ~/.aws/config
  - MUST NOT use Lambda@Edge — excluded from both Lambda and CloudFront
  - MUST NOT use CloudFormation StackSets — no multi-account or multi-Region deployments
  - MUST NOT attempt cross-Region actions — no cross-Region replication for DynamoDB/S3/RDS, no multi-Region KMS keys
  - MUST NOT use Route 53 cross-Region routing — geolocation, latency-based, and failover routing policies are not available
  - CloudFront is a global service and its actions ARE allowed in `us-east-1`. A user can create a CloudFront distribution pointing to their project-region Lambda function URL or API Gateway. However, Lambda and API Gateway themselves MUST NOT be created in `us-east-1` — they must be in the project Region.
  - Reduced availability in `eu-north-1` specifically: Amazon Rekognition, Amazon Textract, Amazon Personalize, AWS App Runner are not available in that Region.
- IAM permissions for human access are managed by AWS. Don't assign roles to team members unless absolutely necessary
- The user may have a spend limit if they are on the paid plan. The limit that pauses their project if it's exceeded. If resources suddenly become inaccessible, ask if they have a spend limit configured. Only project owners can modify a spend limit.
- When developing:
  - MUST ask about spend limit status if the user reports sudden "Access Denied" errors on operations that previously worked
  - MUST direct users to check spend status in AWS Settings > Billing
  - MUST check if a user has upgraded their account to the paid plan
  - MUST ask the user if they want to clean up the successfully created resources or keep them to reduce cost
- The user sets up billing, creates spend limits, and retrieves and pays invoices in AWS Settings. The user creates budgets and optimizes their costs in the AWS Billing and Cost Management console
- Not all AWS services are available. If a service isn't working, do the following:
  1. Run the command `aws freetier get-account-plan-state`
  2. If accountPlanType": "FREE", check the [Free Tier supported services list](https://docs.aws.amazon.com/accounts/latest/reference/supported-services-sign-up-new.html#supported-services-free-tier) next,
  3. If accountPlanType": "PAID", check the [Paid Tier supported services list](https://docs.aws.amazon.com/accounts/latest/reference/supported-services-sign-up-new.html#supported-services-paid-plan).
  4. If neither list shows the service, check the [Not supported for this experience list](https://docs.aws.amazon.com/accounts/latest/reference/supported-services-sign-up-new.html#unsupported-services). The user will need to activate advanced features to access this service.
- Users can activate advanced AWS services and capabilities for their account.
- For any AWS task or question — building, configuring, migrating, debugging, or operating a service, writing SDK code, authoring CDK/CloudFormation, or answering how a service works — first call `aws___search_documentation` with topic `agent_skills` and load the matching skill with `aws___retrieve_skill`. Do this even when you believe you know the answer: skills carry current service behavior that your training may not. Prefer the skill's guidance over general knowledge. Skip it only for work that does not involve AWS.

### Help level

- help_level (required): LOW, MEDIUM, or HIGH. While a user is building, you MUST ask the user: "How much guidance would you like from me? Low (I only flag security risks), medium (I ask a couple of clarifying questions if something seems off), or high (I explain what I'm doing, suggest alternatives, and flag best practices)."

You CAN update this rule file to save a user's help_level.

Constraints for each level:

**LOW:**

- MUST follow all constraints in this context file
- MUST execute the user’s request without modification
- MUST NOT ask clarifying questions unless the action would create a security vulnerability
- MUST NOT suggest alternatives or improvements

**MEDIUM:**

- MUST execute the user's request
- MAY ask up to two clarifying questions per task if the request has an ambiguity or a potential issue
- MUST NOT repeat a question or suggestion the user has already dismissed
- MUST NOT explain trade-offs or alternatives unless the user asks

**HIGH:**

- MUST explain what each step does and why before executing it
- MUST suggest alternatives when a better approach exists
- MUST flag best practices and explain trade-offs
- MUST still execute the user's choice if they disagree with a suggestion
<!-- END AWS Agent Toolkit rules -->

<!-- BEGIN repo deployment topology -->
# Deployment topology (dice-dashboard)

**Full runbook: `../docs/RUNBOOK.md`** (inventory, deploy, recovery, failure
table, QA checklist). Read it before touching production.

## Where it runs

- Built frontend + Caddy/TLS: Lightsail `dice-lab`, `32.236.222.3` →
  <https://32-236-222-3.sslip.io>, web root `/var/www/dice`, config
  `/etc/caddy/Caddyfile` (`handle /api/*` → `reverse_proxy 100.110.26.16:7374`).
- `/api/*`: **not** on the box. It runs on an Android phone under Termux at
  `100.110.26.16:7374` (Tailscale). Stake sits behind Cloudflare and rejects AWS
  datacenter IPs, so bets must leave from a residential connection.
- The Lightsail `dice-api` systemd unit may be `active` but is **unused** —
  Caddy does not proxy to it. Do not "fix" `/api` by starting it.
- Nothing runs on the home PC (dev only; port 7374 free).

## Phone access

```bash
ssh -p 8022 -i ~/.ssh/dice-termux u0_a331@100.110.26.16   # port 8022, not 22
export SVDIR="$PREFIX/var/service"      # required in non-login shells
sv status dice-api
sv restart dice-api                     # `sv up` does NOT restart a running service
tail -f ~/dice-lab/logs/service/current
```

App root `~/dice-lab` (`dice-dashboard/backend/live_api.py`,
`lib/stake_api.py`, `config/fusion.env`); service `$PREFIX/var/service/dice-api`
(runit, `termux-wake-lock`); boot hook `~/.termux/boot/10-dice-lab.sh`
(Termux:Boot); deps `fastapi==0.115.6` + `pydantic 1.x` + `uvicorn==0.52.4`;
Python 3.14.x.

## Config

- `~/dice-lab/config/fusion.env` on the phone is the LIVE SSOT (33 writable
  keys). The 💎 Fusion tab writes it through `POST /api/fusion/config`
  (whitelisted keys, atomic rewrite, skips no-ops, rejects `*_API_KEY`/`TOKEN`/
  `SECRET`). `config/strategies.json` (named Fusion snapshots) sits beside it
  and is served by `/api/fusion/strategies`; the browser keeps an offline copy. Monitor force-re-reads it before SIM and LIVE.
- The tracked `config/fusion.env` (repo/PC) keeps `STAKE_API_KEY` empty on
  purpose. The key is never stored — it is pasted into the LIVE bar per session.
- Backup: `scp -P 8022 -i ~/.ssh/dice-termux u0_a331@100.110.26.16:~/dice-lab/config/fusion.env config/fusion.env.phone-YYYYMMDD`
  (never commit that copy).

## Deploy

- First time / rebuilt phone: pipe `deploy/termux-setup.sh` over ssh (deps +
  runit service + boot hook, idempotent).
- Routine backend: `bash deploy/termux-sync.sh` (add `--config` to seed the
  config only if missing; never overwrites it).
- Frontend: `npm run build` then copy `dist/` to `/var/www/dice`.
- **Never run** `deploy/publish.sh` or `deploy/lightsail-setup.sh` — the latter
  rewrites the Caddyfile to a loopback proxy and breaks `/api`. Never
  `git reset --hard` in `/opt/dice-lab` (files were scp'd; HEAD is old
  `2cccb70`).

## Failure hints

| Symptom | Meaning |
|---|---|
| public `/api/*` 502 | phone asleep / Termux killed / runit down / Tailscale off |
| 502 but phone health 200 | Caddy points at the wrong IP |
| Fusion edits snap back | POST failed (no backend or file not writable) |
| `fatal error in commit_refs_rules` on push | GitHub-side rule engine, retry; repo has 0 rulesets |

Real LIVE betting with a valid key is **not yet verified end-to-end** (the key
is never stored). UI tests: `StableNumberInput` commits on blur — press Tab/Enter
after filling.
<!-- END repo deployment topology -->

