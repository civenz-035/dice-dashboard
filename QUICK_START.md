# 🚀 Dice Lab Dashboard — Quick Start

เว็บแดชบอร์ดสำหรับ simulator ใน repo แม่ (`bin/roll.py`, `bin/fusion_*`)
ใช้ตั้งค่า bot, รัน simulation, ดูผลสด และ (ถ้าต้องการ) วางเดิมพันจริงผ่าน Stake API

> ⚠️ SIM ทุกอย่างรันในเบราว์เซอร์ ไม่ใช้เงินจริง — เฉพาะปุ่ม **🚀 Run Live**
> (หลังยืนยันในกล่องยืนยัน) เท่านั้นที่ไปแตะ Stake

## 🧭 มันรันอยู่ที่ไหน (production)

| ชั้น | อยู่ที่ | หมายเหตุ |
|---|---|---|
| หน้าเว็บ (HTML/JS/CSS) + HTTPS | **Lightsail** `dice-lab` → <https://32-236-222-3.sslip.io> | `/var/www/dice`, Caddy + sslip.io |
| `/api/*` (FastAPI) | **มือถือ Android · Termux** `100.110.26.16:7374` | ต่อผ่าน Tailscale, runit คอย restart |
| `config/fusion.env` (SSOT ของ LIVE) | มือถือ `~/dice-lab/config/fusion.env` | หน้าเว็บเขียนผ่าน `POST /api/fusion/config` |
| คอมที่บ้าน | — | ไม่ต้องเปิด |

เหตุผลที่แยก: Stake อยู่หลัง Cloudflare และบล็อก IP datacenter ของ AWS
⇒ ตัวยิงเดิมพันต้องออกจาก IP บ้าน ส่วนหน้าเว็บอยู่บน Lightsail เพื่อให้เปิดได้
ตลอดแม้มือถือหลับ (SIM ใช้ได้, LIVE/บันทึก config ต้องมี API)

## 🏃 รันในเครื่อง (development)

```bash
cd dice-dashboard

./start.sh          # Linux / WSL / macOS
start.bat           # Windows (หรือ start.ps1)

start.bat -Sim      # หน้าเว็บอย่างเดียว ไม่เปิด backend
```

`start` จะ: เช็ก Node/Python → ติดตั้ง dependency ครั้งแรก → คืน port 3000/7374
ถ้าค้างจากรอบก่อน (เฉพาะ process ของ node/python) → เปิด API เป็น background →
เปิด Vite ที่ <http://localhost:3000>

กด `Ctrl+C` = ปิดทั้ง frontend และ backend

### แยกเทอร์มินัล (ถ้าอยากคุมเอง)

```bash
cd dice-dashboard/backend
pip install -r requirements.txt
python live_api.py            # http://127.0.0.1:7374

cd ../frontend
npm install
npm run dev                   # http://localhost:3000  (proxy /api ไป 7374)
```

`npm run build` = production build (รัน `tsc` ด้วย) → ได้ `frontend/dist/`

## 🌐 Deploy (แยก Frontend / Backend)

ระบบ Production แยก deploy เป็น 2 ฝั่งเพื่อหลบการบล็อก IP datacenter (Cloudflare 403) ของ Stake API:

- **Frontend (`dice-lab`) → AWS Lightsail (`32.236.222.3`)**: เสิร์ฟไฟล์ static จาก `/var/www/dice` ผ่าน Caddy + HTTPS (<https://32-236-222-3.sslip.io>) และ reverse proxy `/api/*` ข้าม Tailscale ไปยังมือถือ
- **Backend (`/api/*`) → Android Termux (`100.110.26.16:8022`)**: รัน FastAPI (`live_api.py` ที่พอร์ต `7374`) ด้วย IP เน็ตบ้าน/มือถือผ่าน Tailscale และคุมด้วย `runit` (`dice-api`)

### วิธีที่ 1: รันสคริปต์เดียวจบ (`deploy.sh`)

```bash
bash dice-dashboard/deploy.sh
```

ขั้นตอนที่ `deploy.sh` ทำให้โดยอัตโนมัติ:
1. ตรวจเครื่องมือที่ต้องใช้ (`npm`, `ssh`, `scp`, `git`) + แสดง git version และเช็กสถานะ `/api/health` กับหน้าเว็บปัจจุบัน
2. ขอยืนยันก่อน deploy ขึ้น Production
3. ทดสอบ SSH ไปยัง **Lightsail** (`ubuntu@32.236.222.3`, key `~/.ssh/dice-lab-key.pem`) และ **Termux** (`u0_a331@100.110.26.16` พอร์ต `8022`, key `~/.ssh/dice-termux`)
4. Build frontend (`npm install && npm run build` ใน `frontend/`)
5. Git sync (`git add -A && commit && push` ถ้ามีการแก้ไขค้างอยู่)
6. **Deploy Frontend → Lightsail**: สำรอง `/var/www/dice` ไว้ที่ `/var/backups/dice-web-*.tgz` แล้ว `scp frontend/dist/.` ไปที่ `/var/www/dice/`
7. **Deploy Backend → Termux (เลือกได้)**: ถามยืนยันก่อนเรียก `deploy/termux-sync.sh` (อัปเดตโค้ด + restart `dice-api` โดย **ไม่เขียนทับ** `~/dice-lab/config/fusion.env` บนมือถือ)
8. ตรวจสอบหลัง deploy (`assets/index-*.js`, `/api/health`, และไฟล์ใน `/var/www/dice/`)

### วิธีที่ 2: แยกสั่งทีละฝั่ง (Manual)

#### หน้าเว็บ → Lightsail (`dice-lab`)

```bash
cd dice-dashboard/frontend && npm run build
scp -r -i ~/.ssh/dice-lab-key.pem dist/. ubuntu@32.236.222.3:/var/www/dice/
```

#### Backend → มือถือ Termux

```bash
# ครั้งแรก (หรือเมื่อลง Termux ใหม่): deps + runit service + boot hook
ssh -p 8022 -i ~/.ssh/dice-termux u0_a331@100.110.26.16 'bash -s' \
    < dice-dashboard/deploy/termux-setup.sh

# อัปเดตโค้ดครั้งต่อไป (ไม่ทับ fusion.env บนมือถือ)
bash dice-dashboard/deploy/termux-sync.sh              # ส่งโค้ด + restart
bash dice-dashboard/deploy/termux-sync.sh --config     # + seed config ถ้ายังไม่มี
```

คุม service บนมือถือ:

```bash
ssh -p 8022 -i ~/.ssh/dice-termux u0_a331@100.110.26.16
export SVDIR="$PREFIX/var/service"
sv status dice-api
sv restart dice-api
tail -f ~/dice-lab/logs/service/current
```

รายละเอียดเต็ม (Caddy, recovery, ต้นทุน, teardown):
[`docs/DEPLOY_LIGHTSAIL.md`](docs/DEPLOY_LIGHTSAIL.md)
และ runbook รวมทุกอย่าง (inventory, health check, failure table, QA checklist):
[`../docs/RUNBOOK.md`](../docs/RUNBOOK.md)

## ⚙️ ค่าตั้งต้น (SSOT)

`config/fusion.env` คือแหล่งความจริงเดียว

- หน้าเว็บ 💎 Fusion → แก้ช่อง → บันทึกลงไฟล์จริง (debounce ~600 ms, ปุ่ม
  **Save → fusion.env** เขียนทันที) → มีบรรทัดสถานะ `saving… / Saved / error`
- ไฟล์ถูกรักษาลำดับบรรทัด, section และคอมเมนต์ภาษาไทยไว้
- `STAKE_API_KEY` **เขียนผ่านเว็บไม่ได้** (ถูกกันด้วย pattern) และในไฟล์ tracked
  ปล่อยว่างไว้โดยตั้งใจ — key ใส่ในช่อง LIVE ทุกเซสชัน ไม่ถูกเก็บ
- CLI ยังใช้ได้: `python bin/set-config.py --file config/fusion.env KEY=VALUE`

## 🎮 ฟีเจอร์หลัก

- **📊 Monitor**:
  - **SIM mode**: equity chart, live roll, KPI 8 ช่อง (เลือกได้ผ่าน `⚙ Metrics`), fullscreen, ปรับความเร็ว 1×–10×
  - **LIVE mode**: วางเดิมพันจริงทีละรอบผ่าน Stake API, แสดง `betId` + `nonce`, มีปุ่ม **↻ Refresh** ดึง balance จริงจาก API และ **Currency Dropdown** (ค้นหาสกุลเงินตาม Currency Presets และสลับสกุลเงินแทงจริงได้ทันที)
- **💎 Fusion (3 แท็บหลัก)**:
  - **💻 Live setting**: ตั้งค่า Bankroll + Live API, กด `🔌 Check API` เพื่ออัปเดต `Start balance = live balance` อัตโนมัติ, และเลือก **Monitor currency presets** (`STAKE_CURRENCY_PRESETS`) บันทึกลง `config/fusion.env`
  - **🎯 Core**: เลือก Strategy Mode (`Wager + Recovery` / `Profit Only`) + Profit Vault โดยส่วน `⚡ Wager & Recovery` จะแสดงเมื่อเลือกโหมด 1
  - **🚀 Configurations**: รวม Auto Calculation, Chance & Multiplier และ Safety Caps ไว้ในหน้าเดียว
- **📚 History (Live Current Session)**:
  - แยกดูทีละโหมด **`SIM`** หรือ **`LIVE`** พร้อม **Live Logs** ไหลลงมา (รายการล่าสุดอยู่บนสุด)
  - มี **Session Summary Block**: `Total Round`, `Win / Lose` (Win Rate %), `Wagered`, `Profit`, `Vault`, `Current Balance` และ `Best Win / Lose` streak
- **🛡️ Server Safety**: ตรวจสอบ/จำกัดพารามิเตอร์ฝั่ง server (rounds, chance 0.01–98%, bet clamp ตาม minimum ของแต่ละสกุลเงิน, หยุดอัตโนมัติเมื่อต่ำกว่า minimum)

## 🔧 Troubleshooting

| อาการ | แก้ |
|---|---|
| `/api/...` ตอบ 404 | มี Vite ตัวที่สองยึด port 3000 โดยไม่มี proxy → `netstat -ano \| findstr :3000` |
| เว็บจริงขึ้น 502 ที่ `/api` | มือถือหลับ / Termux ถูกฆ่า / Tailscale หลุด → เปิด Termux แล้วรัน `~/dice-lab/start-api.sh` |
| แก้ค่า Fusion แล้วเด้งกลับ | `POST /api/fusion/config` ล้มเหลว (ไม่มี backend หรือไฟล์เขียนไม่ได้) → ดูบรรทัด error สีแดงในแผง |
| `Amount too small` | balance ต่ำกว่า minimum ของ currency (POL 0.01, USDT 0.0001) |
| Live bar ต่อไม่ติด | backend ไม่ได้รัน (ในเครื่อง) หรือมือถือ offline (deployed) |
| port 7374 ค้าง (PC) | `netstat -ano \| findstr :7374` แล้ว `taskkill /PID <pid> /F` |

## ⚠️ ข้อจำกัดที่รู้อยู่

- LIVE รองรับเฉพาะ **Mode 1 (Wager)** และ **Mode 2 (Profit)** — ไม่มี mode 3–5
  ของ CLI และไม่มีโหมด vault แบบแยกบัญชี (vault เป็นยอดเสมือนในหน่วยความจำ)
- LIVE ต้องมี API รันอยู่ และ Stake ต้องเห็น IP บ้าน — จาก AWS จะโดน Cloudflare 403
- ไม่มี session persistence — `rolls` อยู่ใน memory เท่านั้น
- รีบูตมือถือแล้ว service จะกลับมาเมื่อเปิดแอป Termux (ลง **Termux:Boot**
  เพื่อให้ขึ้นเอง) และควรตั้ง Battery ของ Termux = Unrestricted

---

**P'Joe** — ถ้าอยากได้ watchdog แจ้งเตือนตอน API ล่ม, backup config จากมือถือ,
หรือลง Termux:Boot ให้อัตโนมัติ บอกได้เลยครับ
