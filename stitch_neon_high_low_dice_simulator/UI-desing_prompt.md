
งาน: นำดีไซน์ UI ใหม่ของ Dice Lab (ธีม Midnight Obsidian) จากไฟล์ที่ Export มาปรับใช้กับโปรเจกต์จริง โดยยังคง Logic และ API ของระบบเดิมไว้ครบถ้วน

สิ่งที่แนบมาในชุด Export:
1. ไฟล์ Design System และ Tailwind Config (สี, ฟอนต์ Alatsi / Instrument Sans / Spline Sans Mono, Spacing, Radius)
2. หน้าจอหลัก 5 แท็บ + การ์ดรายละเอียดเบท:
   - Monitor:
     • แถบควบคุม Execution Mode (SIM / LIVE), Currency, Rounds, Live API Key (Session Only ห้ามบันทึกลงเซิร์ฟเวอร์), Stop on Hit, ปุ่ม Start Bot / Stop
     • บล็อก Current Session (ซ้าย) พร้อมปุ่ม Reset และค่า 6 ตัว: Balance, Profit, Chance / Payout, Loss / Win Streak, Vault, Total Wagered
     • บล็อก Session Graph (ขวา) คู่กับ Current Session: สลับมุมมอง PnL / Balance / Roll, เลือกช่วง 20R / 50R / 100R / ALL, สลับ Y: AUTO / Y: ZERO และเมื่อชี้เมาส์บนกราฟให้แสดง crosshair พร้อม Tooltip แสดง Balance ตัวใหญ่ (สีเขียวเมื่อกำไร +, สีแดงเมื่อติดลบ -) และ Roll ตัวเล็กด้านล่าง
     • ตาราง Live Rolls Feed แสดงข้อมูลเบทแบบเรียลไทม์ (10–20 แถว) และกดที่แถวเพื่อเปิด Modal การ์ด BET INFORMATION (Roll, Chance, Target, Bet, Payout, P/L, Balance, Equity, Con. Loss, Bet ID)
   - Fusion: ตัวเลือก Mode 1/2, Presets, Live Fusion math preview, Auto/Manual toggles, Vault/Chance/Stop rules, Saved Strategies
   - Automation: Master toggle, last_auto_action preview, General / OnLoss / OnWin rules, Auto-Withdraw / Tip, Seed reset, Max Bet Clamp
   - History: ตัวกรอง ALL / LIVE / SIM, สรุปสถิติ, ตารางประวัติที่กดเปิด BET INFORMATION Modal หรือลบรายแถว/ล้างทั้งหมดได้
   - Settings: ตั้งค่า Stake baseUrl mirrors, สกุลเงินเริ่มต้น, Polling preferences, ล้าง LocalStorage cache

คำสั่งสำหรับ Agent:
1. ตรวจสอบโครงสร้าง Frontend ปัจจุบันของโปรเจกต์ก่อน แล้วนำ Tailwind Config และ Design Tokens จากชุด Export ไปตั้งเป็นธีมหลักของแอป
2. แปลงหน้าจอทั้ง 5 แท็บและ Modal การ์ด BET INFORMATION ให้เข้ากับ Component / Routing ของโปรเจกต์โดยรักษารูปลักษณ์ ระยะห่าง สี และ Responsive layout ตามต้นฉบับ
3. เชื่อมข้อมูลและ Event ทั้งหมดเข้ากับ Backend API จริง (เช่น Polling ?after=round, Start/Stop, Reset Session, บันทึกค่า Fusion / Automation / Settings และดึงข้อมูล History) แทนข้อมูลจำลอง (SIM) ในไฟล์ตัวอย่าง
4. ทดสอบการรันทั้งโหมด SIM และ LIVE รวมถึงการทำงานของกราฟ Hover Tooltip และ Modal การ์ดเบทให้ครบทุกหน้า
