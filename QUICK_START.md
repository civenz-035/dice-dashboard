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

## 🌐 Deploy

### หน้าเว็บ → Lightsail

```bash
cd dice-dashboard/frontend && npm run build
scp -r -i ~/.ssh/dice-lab-key.pem dist/. ubuntu@32.236.222.3:/var/www/dice/
```

### Backend → มือถือ Termux

```bash
# ครั้งแรก (หรือเมื่อลง Termux ใหม่): deps + runit service + boot hook
ssh -p 8022 -i ~/.ssh/dice-termux u0_a331@100.110.26.16 'bash -s' \
    < dice-dashboard/deploy/termux-setup.sh

# อัปเดตโค้ดครั้งต่อไป
bash dice-dashboard/deploy/termux-sync.sh              # ส่งโค้ด + restart
bash dice-dashboard/deploy/termux-sync.sh --config     # + seed config ถ้ายังไม่มี
```

คุม service บนมือถือ:

```bash
ssh -p 8022 -i ~/.ssh/dice-termux u0_a331@100.110.26.16
export SVDIR="$PREFIX/var/service"
sv status dice-api
sv down dice-api && sv up dice-api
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

- Configurable menu (เลือก field ที่อยากเห็น), presets จาก `bin/presets.py`
- Monitor: equity chart, live roll, KPI 8 ช่อง (เลือกได้), fullscreen, 1×–10×
- Fusion Bot: Mode 1 Wager / Mode 2 Profit, auto base bet, auto loss mul,
  vault / compound, stop profit / stop loss / stop on hit
- LIVE: ตรวจ balance, รันจริงทีละรอบ, แสดง `betId` + `nonce`
- ค่า safety ฝั่ง server (ไม่ใช่แค่ UI): rounds 1–50, chance 0.01–98,
  bet clamp ตาม minimum ของ currency, หยุดเมื่อต่ำกว่า minimum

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
- `deploy/publish.sh` / `deploy/lightsail-setup.sh` เป็นของดีไซน์เก่า **อย่ารัน**
  (ตัวหลังจะเขียน Caddyfile ทับให้ชี้ `127.0.0.1`)

---

**P'Joe** — ถ้าอยากได้ watchdog แจ้งเตือนตอน API ล่ม, backup config จากมือถือ,
หรือลง Termux:Boot ให้อัตโนมัติ บอกได้เลยครับ
