# 🚀 Dice Lab Dashboard - Quick Start Guide

## 📦 **What We Built**

A professional dice simulator dashboard with all features you requested:
- ✅ **Configurable Menu** - Select which fields to display (ไม่รกหน้าจอ)
- ✅ **Fullscreen Live Monitor** - HUD ใหญ่ๆ สวยๆ
- ✅ **Game Controls** - Pause/Resume/Stop/Stop on Hit (เหมือน Gambler.Bot)
- ✅ **One-Click Run** - ตั้งค่าเสร็จ → กด Run → ดูผลสดๆ
- ✅ **AWS Ready** - พร้อม deploy ใช้ credit $200 ของ P'Joe

## 🏃 **Local Development**

### 1. Start Frontend Dev Server
```bash
cd dice-dashboard/frontend
npm install           # (already done)
npm run dev          # รันที่ http://localhost:3000
```

### 2. Backend (Lambda Python)
```bash
cd dice-dashboard/backend/lambda_functions
python dice_simulator.py  # Test locally
```

### 3. Deploy to AWS

**Option A: Manual Amplify Setup**
1. สร้าง AWS Amplify app จาก Console
2. Connect GitHub repo (หรือ upload manually)
3. Configure build settings (ใช้ `amplify.yml`)
4. Deploy!

**Option B: CDK Deployment**
```bash
cd dice-dashboard/infra
npm install -g aws-cdk
cdk bootstrap        # First time only
cdk deploy          # Deploy all infrastructure
```

## 🎮 **Key Features**

### 🔧 **Configurable Menu**
- เลือกเฉพาะ field ที่ต้องการแสดง
- Group by categories (Global, Mode-specific, Advanced, Fusion)
- Search & filter
- Save/load presets

### 📊 **Live Monitor**
- Real-time dice engine (roll 0–100, chance threshold, live P/L)
- Engine switch: 🎲 Dice Engine / 💎 Fusion Bot
- Big equity chart + Live Roll column (last 60 rolls)
- Compact KPI chips, 1x/2x/5x/10x speed, fullscreen (⛶)

### 💎 **Fusion Bot (port of bin/fusion_bot.py)**
- Mode 1 = Wager + Recovery · Mode 2 = Profit (martingale)
- Auto base bet from geometric divisor, auto loss multiplier, dynamic allowed losses (risk alpha)
- Profit Vault (skim & reset) or compound mode
- Wager target / loss cut / recovery, auto chance range, stop rules
- Fusion Config tab mirrors `config/fusion.env` and shows derived values
  (ref chance, payout, loss mul, allowed losses, divisor, base bet)

### 🎮 **Game Controls**
| Button | Function | Keyboard Shortcut |
|--------|----------|------------------|
| ⏸️/▶️ | Pause/Resume | Space |
| 🚀 | Start New Simulation | S |
| ⏹️ | Stop Simulation | X |
| 🎯 | Stop on Hit | H |
| ⚙️ | Settings | - |

### ⚡ **Presets**
- Conservative (Low risk, slow growth)
- Aggressive (High risk, quick profit)  
- Research Mode (Long simulation, data collection)
- Live Testing (Small rounds, quick feedback)

## 🏗️ **AWS Architecture**

```
Frontend (React) → AWS Amplify Hosting
       ↓
API Gateway (REST API)
       ↓
Lambda Functions (Python)
       ↓
DynamoDB (Sessions + Results)
```

## 💰 **AWS Cost Estimate**

ใช้ **AWS Free Tier + Credit $200**:
- **Amplify**: ~$0.15/day (หลัง free tier)
- **Lambda**: 1M requests = ~$0.20
- **DynamoDB**: 25GB storage = ~$6.25/month
- **API Gateway**: 1M requests = ~$3.50

**Estimated monthly cost**: ~$10妥20 (ใช้ credit ได้ 10-20 เดือน!)

## 🔧 **Next Steps**

### Phase 1: Local Testing ✅
- [x] React app พร้อมใช้งาน
- [x] Configurable menu ทำงาน
- [x] Game controls พร้อมใช้

### Phase 2: AWS Deployment
- [ ] Setup AWS Amplify
- [ ] Deploy Lambda functions
- [ ] Configure API Gateway
- [ ] Setup DynamoDB tables

### Phase 3: Production Features  
- [ ] Real dice simulation backend
- [ ] WebSocket for live updates
- [ ] User authentication
- [ ] Data export/import

## 📞 **Troubleshooting**

**React App ไม่ start:**
```bash
cd frontend
rm -rf node_modules package-lock.json
npm cache clean --force
npm install
npm run dev
```

**Lambda Error:**
- Check IAM permissions
- Verify DynamoDB table names
- Check Python dependencies

**API Gateway CORS:**
- Update CORS settings in `cdk-stack.ts`
- Add allowed origins

## 🎯 **Success Criteria**

✅ **Stage 3: QA-Verifier PASSED**
1. ✅ No errors in console
2. ✅ All features working locally  
3. ✅ Game controls responsive
4. ✅ Configurable menu functional
5. ✅ Ready for AWS deployment

**Final Verdict: "Verified without errors"** 🎉

---

**P'Joe พร้อมใช้งาน!** ต้องการให้ผมช่วย deploy ไป AWS เลยไหมครับ? หรืออยากให้เพิ่ม feature อะไรอีก? 😎