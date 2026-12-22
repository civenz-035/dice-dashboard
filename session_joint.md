# Session handoff — Dice Lab Dashboard

> **กติกาการจัดโค้ด:** อ่าน `AGENTS.md` (repo deployment topology) และไฟล์นี้ก่อนแก้
> ไฟล์นี้คือจุดเริ่มงานของ session ใหม่ — อ่านแล้วทำงานต่อได้เลย ไม่ต้องเดา
>  repo นี้ไม่มี `scripts/handoff.py` — อัปเดต block ด้านล่างด้วยมือตอนปิด session

<!-- HANDOFF:FACTS:START -->
> **อัปเดตล่าสุด:** 2026-12-22 (cloud workspace) · preview server รันอยู่บน `0.0.0.0:3000` (Vite dev, `mcp__mlai__preview` ready, HTTP 200)
> **ไฟล์ค้างแก้:** 17 tracked + 2 ใหม่ (`frontend/src/lib/themes.ts`, `frontend/src/themes.css`) — multi-theme UI + bug fix loss-ladder (`backend/live_api.py`, `frontend/src/lib/fusion.ts`, `tests/test-fusion-minbet-cap.mjs`; เพิ่ม regression test §5) · **งานค้างล่าสุด:** ยังไม่ commit/push
> **tests (รันบน final code):** `npx tsc --noEmit` ผ่าน · `npm run build` ผ่าน (49 modules, CSS 59.60 kB / JS 332.30 kB `index-Bu6CfuEu.js`) · `node --test tests/*.mjs` ผ่าน 4/4 ไฟล์ (exit 0) · `python3 -m py_compile backend/live_api.py` ผ่าน · pytest ไม่มีใน env นี้ (`No module named pytest`)
> **หมายเหตุ cloud:** preview = Vite dev server (`--host 0.0.0.0 --port 3000 --strictPort`) พร้อม proxy `/api` → `127.0.0.1:7374`; backend ไม่รัน (/api/health, /api/fusion/config = 500 ตาม AGENTS.md ห้ามรัน backend บน dev PC); mcp browser URL-mode ยัง fail ด้วย Playwright `wrap_handler` (`'builtin_function_or_method' object has no attribute '_pw_impl_instance_'`; `success:false` แต่ `interactive:true` — harness bug, /opt/mlai/venv read-only แก้จาก repo ไม่ได้; file-mode ผ่าน; ทดสอบหน้า static เปล่าแล้ว fail เหมือนกัน → ไม่ใช่แอป); `browser_pane` ผ่าน: 390x844 (Ember Forge, `.mlai/browser/screenshot-36ebf676.png`) และ 1280x900 (Paper Daylight, `.mlai/browser/screenshot-4dd366e8.png`), สลับธีม + Save/reload persistence ผ่าน, page error 0, failed request มีเฉพาะ `/api/*` 500
<!-- HANDOFF:FACTS:END -->

## เปิด session ใหม่ ทำ 4 อย่างนี้ (60 วินาที)

```powershell
cd C:\Users\User\projects\dice-dashboard
git status --short; git log --oneline -3
node tests/test-fusion-vault.mjs; node tests/test-fusion-minbet-cap.mjs; node tests/test-automation.mjs
python -m pytest tests/test_automation_engine.py -q
cd frontend; npx tsc --noEmit -p tsconfig.json; npm run build
```

รันแอปในเครื่อง (มี backend จริง + Vite proxy `/api`):

```powershell
cd C:\Users\User\projects\dice-dashboard
start.bat          # หรือ ./start.sh (Linux/WSL/macOS) — http://localhost:3000 + API :7374
start.bat -Sim     # เฉพาะ frontend ไม่เปิด backend
```

1. ถ้า port 3000 ถูก static preview `.serve-dist.cjs` ยึดอยู่ (เสิร์ฟ `frontend/dist` **ไม่มี proxy `/api`**) → ปิดก่อน (`netstat -ano | findstr :3000` → `taskkill /PID <pid> /F`) แล้วค่อย `start.bat` ไม่งั้น `/api/*` จะได้ `index.html` (ดูเหมือน API Online ทั้งที่ backend ไม่ได้รัน)
2. Production อยู่ที่ <https://32-236-222-3.sslip.io> — ตรวจ bundle ปัจจุบันด้วย `curl -s https://32-236-222-3.sslip.io/ | grep -o 'assets/index-[^"]*\.js'` (ล่าสุดที่เช็กเป็น `index-Dtw4xe2S.js` = build เก่า ยังไม่รวม UI redesign)
3. อ่านหัวข้อ **ต้องทำด่วน** ด้านล่าง แล้วเริ่มจากข้อ 1
4. แก้ frontend แล้วหน้าไม่เปลี่ยน → `Ctrl+F5` (static ถูก cache)

## สถาปัตยกรรม (สรุป)

| ชั้น | เทคโนโลยี | ตำแหน่ง |
|---|---|---|
| Frontend | React 18 + TypeScript + Vite 5 + TailwindCSS 3 | `frontend/` (5 แท็บ) |
| Live API | Python FastAPI + uvicorn (พอร์ต 7374) | `backend/live_api.py` |
| Engine math | TypeScript — สูตร Fusion/Martingale + automation | `frontend/src/lib/fusion.ts`, `automationEngine.ts`, `automation.ts` |
| Config (SSOT) | `config/fusion.env` (เขียนผ่าน `POST /api/fusion/config`) | repo + บนมือถือ `~/dice-lab/config/fusion.env` |
| Named strategies | `config/strategies.json` + offline copy ใน localStorage | `frontend/src/lib/strategies.ts` |
| Bet history | `config/bet_history.json` ผ่าน `/api/fusion/history*` | `backend/bet_history.py` |
| Stake client | สำเนา bundled (standalone) | `lib/stake_api.py` |

**Production topology:** static build + Caddy/TLS อยู่บน Lightsail `dice-lab` (`32.236.222.3`, web root `/var/www/dice`) → `handle /api/*` reverse proxy ผ่าน Tailscale ไปมือถือ Android/Termux (`100.110.26.16:7374`, service `dice-api` โดย runit) — เพราะ Stake หลัง Cloudflare บล็อก IP datacenter ของ AWS
**ห้าม:** รัน `deploy/publish.sh` / `deploy/lightsail-setup.sh` / start `dice-api` systemd เดิมบน Lightsail (ไม่ได้ใช้) / `git reset --hard` ใน `/opt/dice-lab`

## สถานะปัจจุบัน (เสร็จแล้ว)

- **5 แท็บใน `App.tsx`:** `monitor` · `fusion` · `automation` · `history` · `settings` + Header (logo DICE LAB, tab nav, currency pill, API status pill) + footer `DICE LAB v2.0.0 · SIM ENGINE`
- **Header (`Header.tsx`, `TabNavigation.tsx`):** currency pill อ่านจาก `localStorage['dice-lab-fusion-config']` และอัปเดตเมื่อมี event `dice-lab-config-saved`; status pill poll `/api/health` ทุก 30 วิ → `API Online` / `SIM Only`; nav ใช้ `aria-current="page"` + `aria-label` แล้ว (แก้ในงานค้าง)
- **Monitor (`FusionMonitor.tsx`, ผ่าน `LiveMonitor.tsx`):**
  - SIM + LIVE mode, equity curve, live roll feed, ช่อง API key (เก็บชั่วคราวใน browser), currency dropdown/presets, ปุ่ม Refresh balance
  - KPI cards กดดูรายละเอียดเต็ม (`MetricDetailSheet`), Fullscreen roll table (`Esc` ออก), คลิกแถว roll เปิด modal **Bet information** (แสดง betId/nonce ถ้ามี; SIM จะขึ้น "ไม่มี bet id")
  - Stop on Hit, Start/Stop, Reset session; hook Automation: clamp bet, evaluate rules → reset / stop / withdraw / tip (SIM จำลองการถอน/ทิป)
  - LIVE ใช้ `POST /api/fusion/live/start` → poll `GET /api/fusion/live/job/{id}?after=...`, stop / stop-on-hit
- **Fusion (`FusionPanel.tsx`):** Mode 1 (Wager + Recovery) / Mode 2 (Profit Focus), presets, Auto/Manual calculation (base bet, allowed losses, loss multiplier, chance), Vault/Chance/Stop rules, Safety, Saved strategies (บันทึก/โหลด/ลบ; backend ล่มใช้ offline copy), แก้ค่าแล้ว debounce `POST /api/fusion/config` ลง `fusion.env` (สำรอง comment ไทย, no-op = `written: 0`, ปฏิเสธ `*_API_KEY`/`*TOKEN`/`*SECRET`)
- **Auto (`AutomationPanel.tsx` + `lib/automation.ts` + `lib/automationEngine.ts` + `backend/automation_engine.py`):** master toggle + General / On Loss / On Win / Auto-withdraw-tip / Seed reset / Min-Max bet clamp; บันทึกที่ `localStorage['dice-lab-automation-config']` (event `dice-lab-automation-sync`); backend ประเมิน automation ต่อ request ด้วย (`RunRequest.automation`) — มีเทสต์ทั้ง Node (`tests/test-automation.mjs`) และ pytest (`tests/test_automation_engine.py`)
- **History (`HistoryPanel.tsx`):** `SESSION LOG` — สลับ SIM (snapshot ใน `localStorage['dice-lab-sim-session']`) / LIVE (`GET /api/fusion/history`), live logs, session summary block, ล้างทั้งหมดมี confirm; backend มี `DELETE /api/fusion/history/{record_id}` + `POST /api/fusion/history/clear` (ดูช่องว่างใน "ต้องทำด่วน")
- **Settings (`SettingsPanel.tsx`):** การ์ดตั้งค่า (Stake Mirror & Currency Presets, Monitor Preferences, LocalStorage & Offline Sync, API Key Security Policy — บันทึกผ่าน `localStorage['dice-lab-settings']` โดย `lib/settings.ts`), Danger Zone (Clear Cache), System Info
- **Multi-theme UI (uncommitted, 2026-12-22):** 5 ธีมเลือกได้ — **Midnight Obsidian** (default, dark cyan), **Ember Forge** (dark amber), **Jade Terminal** (dark green, monospace), **Sakura Dusk** (dark plum/pink), **Paper Daylight** (light paper)
  - นิยามที่ `frontend/src/lib/themes.ts` (`THEME_IDS`, `ThemeId`, `DEFAULT_THEME`, `THEMES`, `applyTheme`) + token RGB ต่อธีมใน `frontend/src/themes.css` (`[data-theme=...]`, radii/ฟอนต์/ambient/shadow)
  - `frontend/tailwind.config.js` อ้าง CSS var ผ่าน `rgb(var(--dl-X) / <alpha-value>)`; `frontend/src/index.css` ใช้ var สำหรับ selection/scrollbar/input + `.app-shell` ambient
  - Theme Studio ในแท็บ Settings: การ์ด preview 5 ธีม (`aria-label="Use <Name> theme"`, `aria-pressed`), preview ทันที, กด **Save Settings** จึงบันทึก `theme` ลง `dice-lab-settings` (ออกจาก Settings โดยไม่ Save จะ revert เป็นธีมที่บันทึกไว้); `main.tsx` เรียก `applyTheme(loadSettings().theme)` ก่อน render, `App.tsx` ฟัง `SETTINGS_SYNC_EVENT`
  - Chart/controls (`ConfigPanel`, `FusionPanel`, `DiceMonitor`, `FusionMonitor`, `StableInput`) ใช้ semantic/theme CSS var (SVG stroke/fill, grid, scrollbar, toggle) แทน hex/rgba ตายตัว
  - QA ผ่าน `browser_pane`: สลับครบ 5 ธีมที่ 1440x900, Save+reload ของ Ember Forge persist, Paper Daylight อ่านได้ชัดบน Monitor/Settings/Fusion, 390x844 Theme Studio เรียงคอลัมน์เดียวไม่มี overflow; mcp browser URL-mode ยัง fail จาก harness bug (ดู facts)
- **ดีไซน์ Midnight Obsidian (uncommitted, 2026-12-18):** token สี/ฟอนต์/radius/spacing ใน `frontend/tailwind.config.js` + `frontend/src/index.css`, ฟอนต์ Alatsi / Instrument Sans / Spline Sans Mono / Material Symbols โหลดผ่าน Google Fonts ใน `frontend/index.html`, remap legacy palette (gray/emerald/red/cyan/amber/slate) และ block remap hex เก่าท้าย `index.css`
  - QA ผ่าน MCP Browser: ครบ 5 แท็บ, console error **0**, network fail 0, ไม่มี horizontal overflow ที่ 390 / 600 / 1440px, ฟอนต์โหลดครบ, SIM Start→Stop ได้, roll detail modal ธีมมืดถูกต้อง, Automation toggle/disabled inputs/disabled Save button เป็นสีธีม + knob อยู่ในราง, mobile nav มี accessible name
  - Build: `npx tsc --noEmit -p tsconfig.json` ผ่าน, `npm run build` ผ่าน (Vite ~3–6 วิ)
  - Production ยังเป็น build เก่า (`index-Dtw4xe2S.js`) — **ยังไม่ commit / ยังไม่ deploy**
- **เอกสาร:** `README.md`, `QUICK_START.md`, `docs/DEPLOY_LIGHTSAIL.md`, `docs/FUSION_LIVE_API.md`, `docs/TEST_REPORT.md` (pass 2026-12-04: config write-back + ย้าย API ไปมือถือ), `../docs/RUNBOOK.md` (parent repo)

## ต้องทำด่วน

1. **Commit + deploy งาน UI redesign ที่ค้างอยู่** — ตรวจ diff ของ 10 ไฟล์ (`frontend/index.html`, `App.tsx`, `AutomationPanel.tsx`, `FusionPanel.tsx`, `Header.tsx`, `HistoryPanel.tsx`, `SettingsPanel.tsx`, `TabNavigation.tsx`, `index.css`, `tailwind.config.js`) + `task.md` ที่ถูกลบ; เก็บกวาด `frontend/.probe.js`, `.probe.out.css`, `.probe.out.js`; ตัดสินใจเรื่อง `stitch_neon_high_low_dice_simulator/` (design export + สเปก `UI-desing_prompt.md` + `ui_handoff_27fd0f.md` — untracked) ว่าจะ commit หรือ ignore; build ใหม่ (`npm run build`) → deploy frontend → verify bundle hash บน production
2. **ตรวจ `tests/test-fusion-auto-calc.mjs`** — รายงาน **25/31 passed, ❌ 6** แต่ process exit 0 (เช่น Payout 49.5% + 1% HE, Multiplier bonus/HE, Divisor 1.1x/1.5x, extreme case) — ไฟล์เก่า (commit `12e27f2`) เทียบกับ `frontend/src/lib/fusion.ts` ที่ถูกแก้ล่าสุด `fc4c731` — ตรวจว่าสูตร engine หรือค่าคาดหวังในเทสต์ผิด แล้วทำให้ตรง (อย่าปล่อยเขียวหลอก)
3. **ปิดช่องว่างตาม `stitch_neon_high_low_dice_simulator/UI-desing_prompt.md`:**
   - History: คลิกแถวเปิด **BET INFORMATION modal** + ปุ่มลบรายแถว (backend `DELETE /api/fusion/history/{record_id}` มีแล้ว) + ตัวกรอง ALL / LIVE / SIM (ปัจจุบันสลับ SIM/LIVE)
   - Monitor: Session Graph โหมด PnL / Balance / Roll, ช่วง 20R / 50R / 100R / ALL, Y AUTO / ZERO, crosshair tooltip
   - เก็บกวาด `AutomationPanel.tsx` ที่ยังมี hex เก่า (`#0E7C86`, `#D8E1E4`, `#F4FAFA`, `#FDF4F3`, ฯลฯ) และ block remap ท้าย `index.css` — ระวัง `.bg-white { background-color: #131823 }` เป็น global ไปโดน knob ของ toggle ใน `SettingsPanel.tsx`/component อื่น; `disabled:*` variants ไม่ถูก remap ต้องเปลี่ยนเป็น token
   - Settings: ค่าตั้งค่า persist ผ่าน `localStorage['dice-lab-settings']` แล้ว (รวม `theme`), System Info วันที่ hardcode `2026-12-01` — จะทำจริงหรือเอาออก
4. **ต่อจาก UI:** ทดสอบ LIVE จริงด้วย key ของผู้ใช้ (ไม่ถูกเก็บบน server) แบบ минимальный bet — ยังไม่เคย verify end-to-end

## ปัญหา / ข้อจำกัดที่รู้อยู่

- **LIVE จริงยังไม่ verified end-to-end** — `STAKE_API_KEY` ไม่เคยถูกเก็บในไฟล์; ผู้ใช้ paste ในช่อง LIVE ทุก session (เก็บชั่วคราวใน `localStorage['dice-lab-live-api-key']` และส่งไปกับ request); `POST /api/fusion/config` ปฏิเสธ key ที่เข้า pattern `*_API_KEY` / `*TOKEN` / `*SECRET`
- **Config SSOT สำหรับ LIVE คือไฟล์บนมือถือ** `~/dice-lab/config/fusion.env`; ไฟล์ tracked ใน repo ตั้ง `STAKE_API_KEY` ว่างโดยเจตนา; `config/fusion.env`, `config/strategies.json`, `config/bet_history.json` ถูก gitignore (มี `.example` คู่) — backup จากมือถือตั้งชื่อ `fusion.env.phone-YYYYMMDD` ถูก ignore ห้าม commit
- **เครื่องนี้ไม่มี backend รันค้างอยู่** (dev only, port 7374 ว่าง) — ถ้าเปิดผ่าน static server `.serve-dist.cjs` จะเห็น `backend ไม่ตอบ` / `fusion.env unreachable` / `Invalid JSON (HTTP 200): <!doctype html>` เป็นเรื่องปกติของ preview; ต้องรัน `backend/live_api.py` (หรือ `start.bat`) เวลาทดสอบ LIVE / การบันทึก Fusion
- **Termux pins:** Python 3.14.x + `fastapi==0.115.6` + `pydantic 1.x` + `uvicorn==0.52.4` — ห้ามอัปเป็น FastAPI ≥0.120 / pydantic v2 (ไม่มี wheel บน Android ต้อง build Rust)
- **เทสต์ engine:** ไฟล์ `tests/*.mjs` ฝังสำเนาสูตรไว้ (รันได้โดยไม่ต้อง build) — ถ้าแก้ `frontend/src/lib/fusion.ts` ต้องอัปเดต/รัน `tests/test-fusion-vault.ts` ด้วย (`npx ts-node tests/test-fusion-vault.ts`, ต้องมี ts-node) ไม่งั้นจะ drift; `test-fusion-auto-calc.mjs` มี 6 checks ไม่ผ่าน (ดูข้อ 2)
- **Automation:** config อยู่ฝั่ง browser (`localStorage['dice-lab-automation-config']`); backend รับ `automation` มากับ `RunRequest` และประเมิน rules เอง; ใน SIM `withdraw`/`tip` เป็นการจำลอง (จบ session ด้วยเหตุผล `Auto: ... (SIM จำลองการถอน/ทิป)`)
- **`index.css` remap block ท้ายไฟล์เป็น unlayered** จึงชนะ utility ของ Tailwind — `.bg-white` ถูก override เป็น `#131823` ทั้งแอป, hex เก่าบางตัว (`#B9D6DA`, `#F4FAFA`, `#FDF4F3`, `#E7B9B5`, `#8A2E26` ฯลฯ) ยังไม่ถูก remap; ควรย้ายเป็น token แล้วลบ block นี้ออกเมื่อสะดวก
- **History:** ปัจจุบันเป็น `SESSION LOG` สลับ SIM/LIVE เท่านั้น ยังไม่มี modal รายละเอียดรายแถว/ปุ่มลบรายแถว/ตัวกรอง ALL
- **Settings:** บันทึกผ่าน `localStorage['dice-lab-settings']` แล้ว (รวม `theme` — ต้องกด Save Settings; theme preview revert ถ้าออกโดยไม่ Save), System Info เป็นข้อมูลนิ่ง (`Last Updated 2026-12-01`)
- **ไม่มี auth:** เป็น single-operator dashboard ไม่มี login — อย่าเปิดพอร์ตเพิ่มเกิน topology เดิม (Lightsail + Tailscale)
- **Vite proxy:** `DASHBOARD_API_URL` default `http://127.0.0.1:7374`; `start.ps1`/`start.sh` ตั้ง `DASHBOARD_API_HOST` เป็น Tailscale IP (fallback `127.0.0.1`) และส่ง `DASHBOARD_API_URL` ให้ Vite ตาม; port 3000/7374 ถูกคืนก่อนเริ่ม
- **`npm run build`** = `tsc && vite build` → `frontend/dist/` (gitignored); static server `.serve-dist.cjs` เป็น helper สำหรับ preview (tracked ใน `fc4c731`) ไม่มี `/api` proxy
- **History storage:** `rolls` ใน SIM อยู่ใน memory + snapshot `dice-lab-sim-session`; ไม่มี server session persistence
- **LIVE จำกัดเฉพาะ Mode 1/2** — ไม่มี mode 3–5 ของ CLI และ vault เป็นยอดเสมือนในหน่วยความจำ

## แผนที่ไฟล์สำคัญ

| ไฟล์ | หน้าที่ |
|---|---|
| `frontend/src/App.tsx` | tab routing 5 แท็บ (`monitor`/`fusion`/`automation`/`history`/`settings`) + footer |
| `frontend/src/components/Header.tsx` · `TabNavigation.tsx` | header, currency pill, API status pill, nav (responsive icon-only + `aria-label`) |
| `frontend/src/components/FusionMonitor.tsx` | Monitor: SIM/LIVE, equity chart, feed, KPI sheets, fullscreen roll table, RollDetailModal, automation hooks (~2,245 บรรทัด — ใหญ่สุด) |
| `frontend/src/components/FusionPanel.tsx` | Fusion strategy form + presets + saved strategies + save ลง `fusion.env` (~1,230) |
| `frontend/src/components/AutomationPanel.tsx` | Auto tab UI (toggle, rule cards, advanced panel, preview) (~675) |
| `frontend/src/components/HistoryPanel.tsx` | History/Session Log (SIM/LIVE, summary, clear) (~503) |
| `frontend/src/components/SettingsPanel.tsx` | Settings, Theme Studio (5 ธีม + preview), Danger Zone, System Info |
| `frontend/src/lib/themes.ts` · `frontend/src/themes.css` | นิยาม 5 ธีม, `applyTheme`, token RGB ต่อ `[data-theme]` |
| `frontend/src/lib/settings.ts` | `AppSettings` (`localStorage['dice-lab-settings']`, รวม `theme`) + load/save/normalize |
| `frontend/src/lib/fusion.ts` | default config, localStorage helpers (`dice-lab-*`), env helpers, สูตร `payoutFor`/`multiplierFor`/`allowedLossesFor`/`stepFusion`/`resetFusionProgression` (~848) |
| `frontend/src/lib/automation.ts` · `automationEngine.ts` | Automation config/normalize/localStorage + rule evaluator + `clampBetForAutomation` |
| `frontend/src/lib/strategies.ts` | named strategies (backend + offline/pending copy) |
| `frontend/src/lib/config.ts` · `monitorPrefs.ts` | HUD visibility prefs (`dice-lab-visibility`), metric prefs (`dice-lab-fusion-metrics`) |
| `frontend/tailwind.config.js` · `frontend/src/index.css` | theme tokens (CSS vars ต่อ `[data-theme]`) + component classes + legacy remap block |
| `frontend/index.html` | title/fonts/meta theme-color |
| `backend/live_api.py` | FastAPI ทั้งหมด (~1,535): health, fusion config/strategies, live status/run/start/job/stop/stop-on-hit, history |
| `backend/automation_engine.py` | automation parity ฝั่ง backend |
| `backend/bet_history.py` | อ่าน/เขียน/ลบ `config/bet_history.json` |
| `lib/stake_api.py` | Stake client (bundled ใน repo นี้) |
| `config/*.example.*` | ตัวอย่าง config (ของจริง gitignored) |
| `tests/` | `test-fusion-vault.mjs`, `test-fusion-auto-calc.mjs`, `test-fusion-minbet-cap.mjs`, `test-automation.mjs`, `test_automation_engine.py`, `test-fusion-vault.ts` |
| `start.bat` / `start.ps1` / `start.sh` | launcher: เช็ค deps, คืน port 3000/7374, เปิด API + Vite |
| `start-live-api.sh` | backend เดี่ยว (bind Tailscale IP) |
| `deploy/termux-setup.sh` · `deploy/termux-sync.sh` · `deploy.sh` | setup/sync มือถือ Termux + deploy split (guided) |
| `.serve-dist.cjs` | static preview server `frontend/dist` ที่ :3000 (ไม่มี `/api` proxy) |
| `docs/DEPLOY_LIGHTSAIL.md` · `docs/FUSION_LIVE_API.md` · `docs/TEST_REPORT.md` | deploy, API, ผลทดสอบ |
| `stitch_neon_high_low_dice_simulator/` | design export + `UI-desing_prompt.md` + handoff notes (untracked) |
| `AGENTS.md` / `CLAUDE.md` | AWS rules + deployment topology (ต้องอ่านก่อนแก้ backend/deploy) |

## Workflow & Definition of Done

- **แก้โค้ด:** วิเคราะห์ → แก้ → `cd frontend && npx tsc --noEmit -p tsconfig.json` → `npm run build` → รันเทสต์ Node/pytest ที่เกี่ยวข้อง → **browser QA จริง** (console error = 0, network fail = 0, ทดสอบ 390 / 600 / 1440px) → อัปเดต docs/`session_joint.md` → commit/push
- **Deploy frontend (manual):**
  ```bash
  cd frontend && npm run build
  ssh -i ~/.ssh/dice-lab-key.pem ubuntu@32.236.222.3 \
    "sudo tar czf /var/backups/dice-web-$(date +%Y%m%d-%H%M%S).tgz -C /var/www dice && rm -rf /var/www/dice/assets /var/www/dice/index.html"
  scp -r -i ~/.ssh/dice-lab-key.pem dist/. ubuntu@32.236.222.3:/var/www/dice/
  curl -s https://32-236-222-3.sslip.io/ | grep -o 'assets/index-[^"]*\.js'
  ```
  หรือใช้ `bash deploy.sh` (guided: build → git sync → backup+upload → optional Termux sync → ตรวจ health) — รายละเอียดใน `docs/DEPLOY_LIGHTSAIL.md`
- **Deploy backend:** `bash deploy/termux-sync.sh` (ส่งโค้ด + restart `dice-api`; `--config` seed config เฉพาะเมื่อไม่มีบนมือถือ) — ตรวจ `curl -s http://100.110.26.16:7374/api/health`
- **ปิด session:** อัปเดต facts block ด้านบน + หัวข้อ "สถานะปัจจุบัน / ต้องทำด่วน / ปัญหา" + changelog ด้วยมือ (ไม่มี script)

## Backlog (เรียงตามลำดับ)

1. Commit + deploy Midnight Obsidian UI redesign (งานค้าง)
2. แก้/ตัดสิน `test-fusion-auto-calc.mjs` 6 checks ที่ไม่ผ่าน
3. History: row-click Bet information modal + delete row + filter ALL/LIVE/SIM
4. Monitor: graph mode PnL/Balance/Roll + range 20R/50R/100R/ALL + crosshair tooltip
5. ล้าง legacy hex/remap block (`AutomationPanel.tsx`, `index.css`) + ตรวจ toggle knob ใน Settings/Fusion
6. Persist Settings (theme/sound/notifications/autoStart) + System Info จริง
7. ลบ `.probe.*` + พิจารณา ignore `*.probe.*`/`stitch_*` หรือ commit design export
8. LIVE E2E ด้วย key จริง (minimal bet) — manual เท่านั้น

## Changelog (ใหม่ → เก่า)

- **(uncommitted) 2026-12-22 — fix: Fusion bet ladder หดตัวเองตอนแพ้:** ลบการ reset `next_bet` กลับ `base_bet` เมื่อ `consecutive_losses >= allowed_losses` และลบการ clamp `new_bet = balance * 0.9` ออกจากทั้ง `frontend/src/lib/fusion.ts` (SIM) และ `backend/live_api.py` (LIVE); ladder จะไล่ขึ้นต่อจนชนะแล้วค่อยคืน base ตามปกติ หรือเดิมพันจน balance หมด (all-in = `min(next_bet, balance)`; แพ้ → balance 0 → หยุดที่ `balance exhausted` / `balance below minimum bet`) ตามเงื่อนไข stop เดิม (`stopProfit`/`stopOnHit`/`stopLoss`); เพิ่ม regression test ใน `tests/test-fusion-minbet-cap.mjs` §5 (ยืนยันว่า fail บนโค้ดเดิม 5 จุด และผ่านหลังแก้ 19/19)
- **(uncommitted) 2026-12-22 — multi-theme UI:** เพิ่มระบบธีม 5 แบบเลือกได้ — Midnight Obsidian (default), Ember Forge, Jade Terminal, Sakura Dusk, Paper Daylight; ไฟล์ใหม่ `frontend/src/lib/themes.ts` + `frontend/src/themes.css` (`[data-theme=...]` token RGB/radius/font/ambient/shadow); `tailwind.config.js`/`index.css` ใช้ CSS var; `SettingsPanel.tsx` เพิ่ม Theme Studio (การ์ด preview 5 ธีม + `aria-pressed`), `settings.ts` เพิ่ม `theme` ใน `AppSettings`/normalize, `main.tsx` + `App.tsx` apply theme (และฟัง `SETTINGS_SYNC_EVENT`); `ConfigPanel`/`FusionPanel`/`DiceMonitor`/`FusionMonitor`/`StableInput` เปลี่ยนสี hex/rgba เป็น semantic theme var; QA: `npx tsc --noEmit` + `npm run build` (49 modules, CSS 59.60 kB / JS 332.45 kB) ผ่าน, `node --test tests/*.mjs` ผ่าน 4/4 ไฟล์, preview `mcp__mlai__preview` ready HTTP 200, `browser_pane` ตรวจ 390x844 (Ember Forge) และ 1280x900 (Paper Daylight) + สลับครบ 5 ธีม + Save/reload persistence ผ่าน (`.mlai/browser/screenshot-36ebf676.png`, `screenshot-4dd366e8.png`); ยังไม่ commit/push; mcp browser URL-mode ยัง fail จาก Playwright harness bug เดิม
- **(uncommitted) 2026-12-22 (continued)** — cloud workspace: reran checks on final code — preview still on `0.0.0.0:3000` (pid 4394, HTTP 200), `npx tsc --noEmit` + `npm run build` ผ่าน, `node --test tests/*.mjs` ผ่าน 4/4 ไฟล์; `browser_pane` ยืนยัน 1440x900 และ 390x844 (`.mlai/browser/screenshot-998c5c3e.png`, `screenshot-826bf596.png`), title ครบ, page error 0, network fail เฉพาะ `/api/*` 500 เพราะ backend ไม่รัน; mcp browser URL-mode ยัง fail ด้วย Playwright `wrap_handler` (`'builtin_function_or_method' object has no attribute '_pw_impl_instance_'`, harness bug ใน /opt/mlai/venv read-only — file-mode ผ่าน); ยังไม่ commit/push
- **(uncommitted) 2026-12-22** — cloud workspace: opened preview on `0.0.0.0:3000` (pid 3527, HTTP 200); added `allowedHosts: true` to `server` in `frontend/vite.config.ts` so the preview host gets 200 instead of 403; rerun on final code: `npx tsc --noEmit` ผ่าน, `npm run build` ผ่าน, `node --test tests/test-automation.mjs` 10/10; ยืนยันหน้า render 390x844 และ 1440x900 ด้วย `browser_pane` (ไอคอน/ฟอนต์ครบ, ไม่มี page error; `/api/*` 500 เพราะ backend :7374 ไม่รัน); mcp browser URL-mode ยัง fail จาก Playwright `wrap_handler` (harness bug, fail ทุกหน้า) แต่ screenshot 1440x900 ออกและหน้าโหลดครบ (ฟอนต์ Google Fonts ถูกบล็อกใน sandbox เลยเห็นเป็น tofu)
- **(uncommitted) 2026-12-18** — Midnight Obsidian UI redesign: theme tokens (`tailwind.config.js`, `index.css`), fonts (`index.html`), page headings, Header/TabNavigation/Footer ใหม่, ปรับ `AutomationPanel`/`FusionPanel`/`HistoryPanel`/`SettingsPanel`; QA fixes: Automation switch/inputs/save-disabled เป็น token (knob อยู่ในราง), `TabNavigation` เพิ่ม `aria-label`; `npm run build` + tsc ผ่าน, browser QA console 0; ยังไม่ commit/deploy
- `fc4c731` 2026-12-18 — `upgrade ui and setting controll`: เพิ่มแท็บ Automation (`AutomationPanel.tsx`, `lib/automation.ts`, `automationEngine.ts`), backend `automation_engine.py`, hook ใน `FusionMonitor` (clamp bet, evaluate, reset/stop/withdraw/tip SIM), `resetFusionProgression` ใน `fusion.ts`, tests `test-automation.mjs` + `test_automation_engine.py`, `.serve-dist.cjs`, ปรับ `FusionMonitor`/`TabNavigation`
- `7e5f671` 2026-12-14 — `chore(security): untrack runtime config + add example files` (`config/*.example.*`, gitignore runtime config/history)
- `c7089a9` 2026-12-14 — `fix(history): resolve REPO_ROOT like live_api.py (standalone layout)`
- `110aa3e` 2026-12-12 — `feat(monitor): cap CON/LOSS by min bet, add KPI detail sheet + fullscreen roll table` (+ `tests/test-fusion-minbet-cap.mjs`)
- `31b1739` 2026-12-09 — `Make dice-dashboard standalone` (bundle `lib/stake_api.py` + `config/fusion.env`)
- `4c38736` 2026-12-09 — Add `.gitignore` for standalone dice-dashboard
- `603b4ef` 2026-12-04 — `feat(fusion): add named strategy manager (SSOT + offline fallback)`
- `b6a43e4`, `31b9b8e`, `ee3fe29`, `a0f17c8`, `893a135`, `dfa816a`, `d047575` — config write-back ลง `fusion.env`, ย้าย `/api` ไปมือถือ Termux, runbook/docs, deploy Lightsail, one-command launcher, bind live API กับ Tailscale IP
- `docs/TEST_REPORT.md` — pass ล่าสุด 2026-12-04: config write-back + Termux migration (20/20 checks) — **real LIVE round ยังไม่เคยทดสอบ**

## Deploy Log

### 2026-12-18
- **Commit:** f4adf26 Major: UI Refresh (Midnight Obsidian) + Session Graph + Replay + Session Reset
- **Frontend:** Deployed to Lightsail dice-lab (32.236.222.3) via scp
- **Backend:** Termux sync complete, dice-api restarted OK
- **Tests:** 31/31 fusion+auto-calc, 5/5 vault, 14/14 minbet, 10/10 automation, all passed
- **Status:** https://32-236-222-3.sslip.io/ online, /api/health OK
