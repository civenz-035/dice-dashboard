import { useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  type AutomationConfig,
  DEFAULT_AUTOMATION,
  cloneAutomationConfig,
  parsePrecision8,
  saveAutomationConfig,
} from '../lib/automation'
import {
  listActiveRules,
  validateAutomationConfig,
  type ActiveRule,
} from '../lib/automationEngine'

interface AutomationPanelProps {
  config: AutomationConfig
  onConfigChange: (config: AutomationConfig) => void
}

const INK = 'text-dark-on-surface'
const MUTED = 'text-dark-on-surface-variant'
const BORDER = 'border-dark-outline-variant'

function Switch({
  checked,
  onChange,
  label,
}: {
  checked: boolean
  onChange: (next: boolean) => void
  label: string
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={`เปิด/ปิด ${label}`}
      onClick={() => onChange(!checked)}
      className={`relative h-6 w-11 shrink-0 rounded-full border motion-safe:transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neon-gold focus-visible:ring-offset-2 focus-visible:ring-offset-dark-background ${
        checked
          ? 'bg-dark-primary-container border-dark-primary-container'
          : 'bg-dark-surface-container-highest border-dark-outline-variant'
      }`}
    >
      <span
        aria-hidden="true"
        className={`absolute left-0.5 top-0.5 h-4 w-4 rounded-full shadow-sm motion-safe:transition-transform motion-reduce:transition-none ${
          checked ? 'translate-x-5 bg-dark-on-primary-container' : 'translate-x-0 bg-dark-on-surface-variant'
        }`}
      />
    </button>
  )
}

function NumberField({
  value,
  onChange,
  disabled,
  label,
  suffix,
}: {
  value: number
  onChange: (next: number) => void
  disabled?: boolean
  label: string
  suffix?: string
}) {
  return (
    <label className="flex items-center gap-1.5">
      <input
        type="number"
        inputMode="decimal"
        min={0}
        step="any"
        aria-label={label}
        value={Number.isFinite(value) ? value : 0}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value === '' ? 0 : parsePrecision8(e.target.value))}
        className="h-10 w-24 rounded-lg border border-dark-outline-variant bg-dark-surface-container-lowest px-2.5 text-right text-sm tabular-nums text-dark-on-surface outline-none focus:border-neon-gold focus:ring-2 focus:ring-neon-gold/20 disabled:cursor-not-allowed disabled:bg-dark-surface-container-low disabled:text-dark-outline"
      />
      {suffix && <span className={`text-xs ${MUTED}`}>{suffix}</span>}
    </label>
  )
}

function RuleRow({
  label,
  helper,
  enabled,
  value,
  onToggle,
  onValue,
  suffix = 'ตา',
}: {
  label: string
  helper?: string
  enabled: boolean
  value: number
  onToggle: (next: boolean) => void
  onValue: (next: number) => void
  suffix?: string
}) {
  return (
    <div
      className={`flex min-h-[64px] items-center justify-between gap-3 rounded-lg border px-3 py-2.5 motion-safe:transition-colors ${
        enabled ? 'border-accent/35 bg-accent/[0.08]' : `${BORDER} bg-surface`
      }`}
    >
      <div className="flex min-w-0 items-center gap-3">
        <Switch checked={enabled} onChange={onToggle} label={label} />
        <div className="min-w-0">
          <div className={`text-sm font-medium ${enabled ? INK : MUTED}`}>{label}</div>
          {helper && <div className={`mt-0.5 text-xs ${MUTED}`}>{helper}</div>}
        </div>
      </div>
      <NumberField value={value} onChange={onValue} disabled={!enabled} label={label} suffix={suffix} />
    </div>
  )
}

function SectionTitle({ children, note }: { children: ReactNode; note?: string }) {
  return (
    <div className="mb-2.5 flex flex-wrap items-baseline justify-between gap-1">
      <h2 className={`text-sm font-semibold ${INK}`}>{children}</h2>
      {note && <span className={`text-xs ${MUTED}`}>{note}</span>}
    </div>
  )
}

function MetricSelect({
  value,
  onChange,
  label,
  options,
}: {
  value: string
  onChange: (next: string) => void
  label: string
  options: { value: string; label: string }[]
}) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={`h-10 rounded-lg border bg-surface px-2 text-sm ${INK} ${BORDER} outline-none focus:border-neon-gold focus:ring-2 focus:ring-neon-gold/20`}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  )
}

const METRIC_OPTIONS = [
  { value: 'profit', label: 'กำไร' },
  { value: 'balance', label: 'ยอดเงิน' },
  { value: 'wagered', label: 'ยอดเดิมพันสะสม' },
  { value: 'bets', label: 'จำนวนตา' },
]

const AutomationPanel = ({ config, onConfigChange }: AutomationPanelProps) => {
  const [draft, setDraft] = useState<AutomationConfig>(() => cloneAutomationConfig(config))
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [savedAt, setSavedAt] = useState<Date | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [confirmReset, setConfirmReset] = useState(false)

  useEffect(() => {
    setDraft(cloneAutomationConfig(config))
  }, [config])

  const errors = useMemo(() => validateAutomationConfig(draft), [draft])
  const activeRules = useMemo(() => listActiveRules(draft), [draft])
  const advancedRules = activeRules.filter((r) => r.group === 'advanced')
  const dirty = JSON.stringify(draft) !== JSON.stringify(config)

  const mutate = (fn: (next: AutomationConfig) => void) => {
    setDraft((prev) => {
      const next = cloneAutomationConfig(prev)
      fn(next)
      return next
    })
    setSavedAt(null)
    setSaveError(null)
  }

  const handleSave = () => {
    const finalConfig = cloneAutomationConfig(draft)
    const finalErrors = validateAutomationConfig(finalConfig)
    if (finalErrors.length > 0) {
      setSaveError('ยังบันทึกไม่ได้: ' + finalErrors[0])
      return
    }
    setSaving(true)
    const ok = saveAutomationConfig(finalConfig)
    setSaving(false)
    if (!ok) {
      setSaveError('บันทึกไม่สำเร็จ พื้นที่เก็บข้อมูลของเบราว์เซอร์อาจถูกปิดอยู่')
      return
    }
    setDraft(finalConfig)
    onConfigChange(finalConfig)
    setSaveError(null)
    setSavedAt(new Date())
  }

  const handleResetDefaults = () => {
    if (!confirmReset) {
      setConfirmReset(true)
      return
    }
    setDraft(cloneAutomationConfig(DEFAULT_AUTOMATION))
    setConfirmReset(false)
    setSavedAt(null)
    setSaveError(null)
  }

  const savedLabel = savedAt
    ? `บันทึกแล้ว ${savedAt.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })}`
    : dirty
      ? 'มีการเปลี่ยนแปลงที่ยังไม่บันทึก'
      : 'ค่า Auto ถูกบันทึกอยู่ในเครื่องนี้'

  const ruleGroup = (title: string, rules: ActiveRule[]) => {
    if (rules.length === 0) return null
    return (
      <div>
        <div className={`mb-1.5 text-xs font-semibold uppercase tracking-wide ${MUTED}`}>{title}</div>
        <div className="flex flex-wrap gap-1.5">
          {rules.map((r) => (
            <span
              key={r.id}
              className="inline-flex items-center rounded-full border border-accent/35 bg-accent/[0.08] px-2.5 py-1 text-xs text-accent"
            >
              {r.label}
            </span>
          ))}
        </div>
      </div>
    )
  }

  return (
    <div className="h-full overflow-y-auto bg-dark-background px-3 py-3 sm:px-6 sm:py-5">
      <div className="mx-auto w-full max-w-[920px] overflow-hidden rounded-lg bg-surface text-dark-on-surface shadow-raised ring-1 ring-black/10">
        <header className="border-b border-border px-4 py-5 sm:px-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs font-semibold uppercase tracking-[0.14em] text-neon-gold">
                ตั้งค่าอัตโนมัติ
              </div>
              <h1 className="mt-1.5 text-[22px] font-semibold leading-tight sm:text-2xl">
                เปิด Auto ให้ทำงานในคลิกเดียว
              </h1>
              <p className={`mt-2 max-w-[60ch] text-sm leading-relaxed ${MUTED}`}>
                จัดตัวเลือกที่ใช้บ่อยไว้ด้านบน ซ่อนค่าขั้นสูงไว้ด้านล่าง และแสดงสถานะการทำงานให้เห็นชัดเจนทุกครั้ง
              </p>
            </div>
            <div
              className={`inline-flex shrink-0 items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium ${
                draft.enabled
                  ? 'border-accent/35 bg-accent/[0.08] text-accent'
                  : 'border-border bg-surface text-dark-on-surface-variant'
              }`}
            >
              <span
                aria-hidden="true"
                className={`h-2 w-2 rounded-full ${draft.enabled ? 'bg-accent' : 'bg-dark-outline'}`}
              />
              {draft.enabled ? 'Auto เปิดอยู่' : 'Auto ปิดอยู่'}
            </div>
          </div>
        </header>

        <div className="space-y-5 px-4 py-5 sm:px-6">
          <section aria-labelledby="auto-main-toggle">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-accent/35 bg-accent/[0.08] px-4 py-3.5">
              <div className="flex min-w-0 items-center gap-3">
                <Switch
                  checked={draft.enabled}
                  onChange={(next) => mutate((d) => { d.enabled = next })}
                  label="Auto ทั้งหมด"
                />
                <div className="min-w-0">
                  <div id="auto-main-toggle" className={`text-sm font-semibold ${INK}`}>
                    ใช้ Auto กับรอบถัดไป
                  </div>
                  <div className={`mt-0.5 text-xs ${MUTED}`}>
                    ปิดไว้เพื่อเก็บกฎแต่ไม่ให้ทำงาน · ผลของแต่ละตาจะถูกตรวจตามลำดับ หยุดก่อนรีเซ็ตเสมอ
                  </div>
                </div>
              </div>
            </div>
          </section>

          {activeRules.length > 0 && (
            <section aria-label="กฎที่เปิดอยู่" className="space-y-2.5 rounded-lg border border-border bg-background px-4 py-3">
              <div className="flex items-center justify-between gap-2">
                <div className={`text-sm font-semibold ${INK}`}>กำลังทำงาน {activeRules.length} เงื่อนไข</div>
                <div className={`text-xs ${MUTED}`}>
                  {draft.enabled ? 'จะเริ่มใช้เมื่อเริ่มรอบใหม่' : 'ยังไม่ทำงาน เพราะ Auto ปิดอยู่'}
                </div>
              </div>
              {ruleGroup('ใช้บ่อย', activeRules.filter((r) => r.group === 'use'))}
              {ruleGroup('ขั้นสูง', advancedRules)}
            </section>
          )}

          <section aria-labelledby="auto-frequent">
            <SectionTitle note="ตัวเลือกที่ใช้บ่อยที่สุด">ใช้บ่อย</SectionTitle>
            <div id="auto-frequent" className="grid gap-2.5 md:grid-cols-2">
              <RuleRow
                label="หยุดเมื่อครบจำนวนตา"
                helper="จบรอบเมื่อเดิมพันครบ N ตา"
                enabled={draft.reset.general.stopAfterBets.enabled}
                value={draft.reset.general.stopAfterBets.value}
                onToggle={(next) => mutate((d) => { d.reset.general.stopAfterBets.enabled = next })}
                onValue={(next) => mutate((d) => { d.reset.general.stopAfterBets.value = next })}
              />
              <RuleRow
                label="รีเซ็ตทุกจำนวนตา"
                helper="กลับไปเริ่มไม้แรกหลังครบ N ตา"
                enabled={draft.reset.general.resetAfterBets.enabled}
                value={draft.reset.general.resetAfterBets.value}
                onToggle={(next) => mutate((d) => { d.reset.general.resetAfterBets.enabled = next })}
                onValue={(next) => mutate((d) => { d.reset.general.resetAfterBets.value = next })}
              />
              <RuleRow
                label="หยุดเมื่อแพ้ติดกัน"
                helper="นับเฉพาะแพ้ต่อเนื่อง รีเซ็ตเมื่อชนะ"
                enabled={draft.reset.onLoss.stopAfterLossesInRow.enabled}
                value={draft.reset.onLoss.stopAfterLossesInRow.value}
                onToggle={(next) => mutate((d) => { d.reset.onLoss.stopAfterLossesInRow.enabled = next })}
                onValue={(next) => mutate((d) => { d.reset.onLoss.stopAfterLossesInRow.value = next })}
              />
              <RuleRow
                label="รีเซ็ตเมื่อแพ้ติดกัน"
                helper="ตัดไม้ที่แพ้ต่อเนื่องแล้วเริ่มไม้แรก"
                enabled={draft.reset.onLoss.resetAfterLossesInRow.enabled}
                value={draft.reset.onLoss.resetAfterLossesInRow.value}
                onToggle={(next) => mutate((d) => { d.reset.onLoss.resetAfterLossesInRow.enabled = next })}
                onValue={(next) => mutate((d) => { d.reset.onLoss.resetAfterLossesInRow.value = next })}
              />
            </div>
          </section>

          <section aria-label="ตั้งค่าขั้นสูง">
            <button
              type="button"
              aria-expanded={advancedOpen}
              aria-controls="auto-advanced-panel"
              onClick={() => setAdvancedOpen((v) => !v)}
              className={`flex w-full items-center justify-between gap-3 rounded-lg border ${BORDER} bg-surface px-4 py-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-neon-gold focus-visible:ring-offset-2`}
            >
              <span>
                <span className={`block text-sm font-semibold ${INK}`}>ตั้งค่าขั้นสูง</span>
                <span className={`mt-0.5 block text-xs ${MUTED}`}>
                  เมื่อชนะ · Auto Withdraw · ขอบเขตเดิมพัน · Reset Seed
                </span>
              </span>
              <span className="flex items-center gap-2">
                {advancedRules.length > 0 && (
                  <span className="rounded-full bg-accent/15 px-2 py-0.5 text-xs font-medium text-accent">
                    เปิด {advancedRules.length}
                  </span>
                )}
                <svg
                  aria-hidden="true"
                  viewBox="0 0 20 20"
                  className={`h-5 w-5 ${MUTED} motion-safe:transition-transform motion-reduce:transition-none ${advancedOpen ? 'rotate-180' : ''}`}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                >
                  <path d="M5 7.5l5 5 5-5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </span>
            </button>

            {advancedOpen && (
              <div id="auto-advanced-panel" className="mt-2.5 space-y-5 rounded-lg border border-border bg-background px-4 py-4">
                <div>
                  <SectionTitle note="รีเซ็ตไม้เมื่อชนะ">เมื่อชนะ</SectionTitle>
                  <div className="grid gap-2 md:grid-cols-2">
                    <RuleRow
                      label="หยุดเมื่อชนะติดกัน"
                      enabled={draft.reset.onWin.stopAfterWinsInRow.enabled}
                      value={draft.reset.onWin.stopAfterWinsInRow.value}
                      onToggle={(next) => mutate((d) => { d.reset.onWin.stopAfterWinsInRow.enabled = next })}
                      onValue={(next) => mutate((d) => { d.reset.onWin.stopAfterWinsInRow.value = next })}
                    />
                    <RuleRow
                      label="รีเซ็ตเมื่อชนะติดกัน"
                      enabled={draft.reset.onWin.resetAfterWinsInRow.enabled}
                      value={draft.reset.onWin.resetAfterWinsInRow.value}
                      onToggle={(next) => mutate((d) => { d.reset.onWin.resetAfterWinsInRow.enabled = next })}
                      onValue={(next) => mutate((d) => { d.reset.onWin.resetAfterWinsInRow.value = next })}
                    />
                    <RuleRow
                      label="หยุดเมื่อชนะรวม"
                      enabled={draft.reset.onWin.stopAfterWins.enabled}
                      value={draft.reset.onWin.stopAfterWins.value}
                      onToggle={(next) => mutate((d) => { d.reset.onWin.stopAfterWins.enabled = next })}
                      onValue={(next) => mutate((d) => { d.reset.onWin.stopAfterWins.value = next })}
                    />
                    <RuleRow
                      label="รีเซ็ตทุกครั้งที่ชนะ"
                      enabled={draft.reset.onWin.resetAfterEveryWins.enabled}
                      value={draft.reset.onWin.resetAfterEveryWins.value}
                      onToggle={(next) => mutate((d) => { d.reset.onWin.resetAfterEveryWins.enabled = next })}
                      onValue={(next) => mutate((d) => { d.reset.onWin.resetAfterEveryWins.value = next })}
                      suffix="ครั้ง"
                    />
                  </div>
                </div>

                <div>
                  <SectionTitle note="ตัวเลขคือจำนวนเงิน">เมื่อแพ้</SectionTitle>
                  <div className="grid gap-2 md:grid-cols-2">
                    <RuleRow
                      label="หยุดเมื่อแพ้รวม"
                      enabled={draft.reset.onLoss.stopAfterLosses.enabled}
                      value={draft.reset.onLoss.stopAfterLosses.value}
                      onToggle={(next) => mutate((d) => { d.reset.onLoss.stopAfterLosses.enabled = next })}
                      onValue={(next) => mutate((d) => { d.reset.onLoss.stopAfterLosses.value = next })}
                    />
                    <RuleRow
                      label="รีเซ็ตทุกครั้งที่แพ้"
                      enabled={draft.reset.onLoss.resetAfterEveryLosses.enabled}
                      value={draft.reset.onLoss.resetAfterEveryLosses.value}
                      onToggle={(next) => mutate((d) => { d.reset.onLoss.resetAfterEveryLosses.enabled = next })}
                      onValue={(next) => mutate((d) => { d.reset.onLoss.resetAfterEveryLosses.value = next })}
                      suffix="ครั้ง"
                    />
                    <RuleRow
                      label="หยุดเมื่อเสียติดกัน"
                      enabled={draft.reset.onLoss.stopAfterValueLostInRow.enabled}
                      value={draft.reset.onLoss.stopAfterValueLostInRow.value}
                      onToggle={(next) => mutate((d) => { d.reset.onLoss.stopAfterValueLostInRow.enabled = next })}
                      onValue={(next) => mutate((d) => { d.reset.onLoss.stopAfterValueLostInRow.value = next })}
                      suffix=""
                    />
                    <RuleRow
                      label="รีเซ็ตเมื่อเสียติดกัน"
                      enabled={draft.reset.onLoss.resetAfterValueLostInRow.enabled}
                      value={draft.reset.onLoss.resetAfterValueLostInRow.value}
                      onToggle={(next) => mutate((d) => { d.reset.onLoss.resetAfterValueLostInRow.enabled = next })}
                      onValue={(next) => mutate((d) => { d.reset.onLoss.resetAfterValueLostInRow.value = next })}
                      suffix=""
                    />
                    <RuleRow
                      label="หยุดเมื่อเสียสะสม"
                      enabled={draft.reset.onLoss.stopAfterValueLost.enabled}
                      value={draft.reset.onLoss.stopAfterValueLost.value}
                      onToggle={(next) => mutate((d) => { d.reset.onLoss.stopAfterValueLost.enabled = next })}
                      onValue={(next) => mutate((d) => { d.reset.onLoss.stopAfterValueLost.value = next })}
                      suffix=""
                    />
                    <RuleRow
                      label="รีเซ็ตทุกยอดเสียสะสม"
                      enabled={draft.reset.onLoss.resetAfterEveryValueLost.enabled}
                      value={draft.reset.onLoss.resetAfterEveryValueLost.value}
                      onToggle={(next) => mutate((d) => { d.reset.onLoss.resetAfterEveryValueLost.enabled = next })}
                      onValue={(next) => mutate((d) => { d.reset.onLoss.resetAfterEveryValueLost.value = next })}
                      suffix=""
                    />
                    <RuleRow
                      label="รีเซ็ตเมื่อได้ติดกัน"
                      enabled={draft.reset.onWin.resetAfterValueWonInRow.enabled}
                      value={draft.reset.onWin.resetAfterValueWonInRow.value}
                      onToggle={(next) => mutate((d) => { d.reset.onWin.resetAfterValueWonInRow.enabled = next })}
                      onValue={(next) => mutate((d) => { d.reset.onWin.resetAfterValueWonInRow.value = next })}
                      suffix=""
                    />
                    <RuleRow
                      label="หยุดเมื่อได้สะสม"
                      enabled={draft.reset.onWin.stopAfterValueWon.enabled}
                      value={draft.reset.onWin.stopAfterValueWon.value}
                      onToggle={(next) => mutate((d) => { d.reset.onWin.stopAfterValueWon.enabled = next })}
                      onValue={(next) => mutate((d) => { d.reset.onWin.stopAfterValueWon.value = next })}
                      suffix=""
                    />
                  </div>
                  <p className={`mt-2 text-xs ${MUTED}`}>
                    เงื่อนไขแบบ "ตั้งแต่ N" ยังไม่เปิดใช้ เพราะยังไม่มีการนิยามความหมายที่ชัดเจน
                  </p>
                </div>

                <div>
                  <SectionTitle note="LIVE จะหยุดให้อัตโนมัติจนกว่าระบบถอน/ทิปจะพร้อม">
                    Auto Withdraw
                  </SectionTitle>
                  <div className="space-y-2.5 rounded-lg border border-border bg-surface p-3">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <Switch
                          checked={draft.advanced.autoWithdraw.enabled}
                          onChange={(next) => mutate((d) => { d.advanced.autoWithdraw.enabled = next })}
                          label="Auto Withdraw"
                        />
                        <span className={`text-sm font-medium ${draft.advanced.autoWithdraw.enabled ? INK : MUTED}`}>
                          หยุดเมื่อถึงขีดจำกัด
                        </span>
                      </div>
                    </div>
                    <div className={draft.advanced.autoWithdraw.enabled ? 'grid gap-2.5 sm:grid-cols-2' : 'hidden'}>
                      <div className="rounded-lg border border-border p-3">
                        <div className={`mb-2 text-xs font-semibold ${MUTED}`}>ขีดจำกัดล่าง</div>
                        <div className="flex flex-wrap items-center gap-2">
                          <MetricSelect
                            label="ตัววัดขีดจำกัดล่าง"
                            value={draft.advanced.autoWithdraw.lowerLimit.when}
                            onChange={(next) => mutate((d) => { d.advanced.autoWithdraw.lowerLimit.when = next as typeof d.advanced.autoWithdraw.lowerLimit.when })}
                            options={METRIC_OPTIONS}
                          />
                          <span className={`text-sm ${MUTED}`}>น้อยกว่า</span>
                          <NumberField
                            label="ขีดจำกัดล่าง"
                            value={draft.advanced.autoWithdraw.lowerLimit.isLessThan}
                            onChange={(next) => mutate((d) => { d.advanced.autoWithdraw.lowerLimit.isLessThan = next })}
                          />
                          <span className={`text-sm ${MUTED}`}>แล้วหยุด</span>
                        </div>
                      </div>
                      <div className="rounded-lg border border-border p-3">
                        <div className={`mb-2 text-xs font-semibold ${MUTED}`}>ขีดจำกัดบน</div>
                        <div className="flex flex-wrap items-center gap-2">
                          <MetricSelect
                            label="ตัววัดขีดจำกัดบน"
                            value={draft.advanced.autoWithdraw.upperLimit.when}
                            onChange={(next) => mutate((d) => { d.advanced.autoWithdraw.upperLimit.when = next as typeof d.advanced.autoWithdraw.upperLimit.when })}
                            options={METRIC_OPTIONS}
                          />
                          <span className={`text-sm ${MUTED}`}>มากกว่า</span>
                          <NumberField
                            label="ขีดจำกัดบน"
                            value={draft.advanced.autoWithdraw.upperLimit.isMoreThan}
                            onChange={(next) => mutate((d) => { d.advanced.autoWithdraw.upperLimit.isMoreThan = next })}
                          />
                          <MetricSelect
                            label="การทำงานเมื่อถึงขีดจำกัดบน"
                            value={draft.advanced.autoWithdraw.upperLimit.then}
                            onChange={(next) => mutate((d) => { d.advanced.autoWithdraw.upperLimit.then = next as typeof d.advanced.autoWithdraw.upperLimit.then })}
                            options={[
                              { value: 'stop', label: 'หยุด' },
                              { value: 'withdraw', label: 'ถอน (SIM)' },
                              { value: 'tip', label: 'ทิป (SIM)' },
                            ]}
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                <div>
                  <SectionTitle note="ใช้จำกัดไม้ก่อนวางเดิมพัน">ขอบเขตเดิมพัน</SectionTitle>
                  <div className="grid gap-2 md:grid-cols-2">
                    <RuleRow
                      label="เดิมพันขั้นต่ำ"
                      enabled={draft.advanced.minMaxBet.minBet.enabled}
                      value={draft.advanced.minMaxBet.minBet.value}
                      onToggle={(next) => mutate((d) => { d.advanced.minMaxBet.minBet.enabled = next })}
                      onValue={(next) => mutate((d) => { d.advanced.minMaxBet.minBet.value = next })}
                      suffix=""
                    />
                    <RuleRow
                      label="เดิมพันสูงสุด"
                      enabled={draft.advanced.minMaxBet.maxBet.enabled}
                      value={draft.advanced.minMaxBet.maxBet.value}
                      onToggle={(next) => mutate((d) => { d.advanced.minMaxBet.maxBet.enabled = next })}
                      onValue={(next) => mutate((d) => { d.advanced.minMaxBet.maxBet.value = next })}
                      suffix=""
                    />
                  </div>
                </div>

                <div>
                  <SectionTitle note="รีเซ็ต progression ตามเงื่อนไข">Reset Seed</SectionTitle>
                  <div className="grid gap-2 md:grid-cols-2">
                    {(
                      [
                        ['afterEveryBets', 'ทุกจำนวนตา', 'ตา'],
                        ['afterEveryWins', 'ทุกครั้งที่ชนะ', 'ครั้ง'],
                        ['afterEveryWinsInRow', 'ชนะติดกัน', 'ตา'],
                        ['afterEveryLosses', 'ทุกครั้งที่แพ้', 'ครั้ง'],
                        ['afterEveryLossesInRow', 'แพ้ติดกัน', 'ตา'],
                        ['afterEveryProfit', 'เมื่อกำไรครบ', ''],
                      ] as const
                    ).map(([key, text, suffix]) => (
                      <RuleRow
                        key={key}
                        label={text}
                        enabled={draft.advanced.resetSeed[key].enabled}
                        value={draft.advanced.resetSeed[key].value}
                        onToggle={(next) => mutate((d) => { d.advanced.resetSeed[key].enabled = next })}
                        onValue={(next) => mutate((d) => { d.advanced.resetSeed[key].value = next })}
                        suffix={suffix}
                      />
                    ))}
                  </div>
                </div>
              </div>
            )}
          </section>
        </div>

        <footer className="sticky bottom-0 border-t border-border bg-surface/95 px-4 py-3.5 backdrop-blur sm:px-6">
          {(errors.length > 0 || saveError) && (
            <div
              role="alert"
              className="mb-3 rounded-lg border border-dark-danger/50 bg-dark-danger-container px-3 py-2 text-xs text-dark-on-danger-container"
            >
              {saveError ?? `แก้ไขก่อนบันทึก: ${errors[0]}${errors.length > 1 ? ` และอีก ${errors.length - 1} รายการ` : ''}`}
            </div>
          )}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className={`text-xs ${MUTED}`} aria-live="polite">
              {savedLabel}
              {dirty && savedAt === null && errors.length === 0 && activeRules.length > 0 && (
                <span className="block pt-0.5">กฎที่เปิดอยู่จะยังไม่ทำงานจนกว่าจะกดบันทึก</span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {confirmReset ? (
                <>
                  <button
                    type="button"
                    onClick={handleResetDefaults}
                    className="h-10 rounded-lg border border-dark-danger/50 bg-dark-danger-container px-3 text-sm font-medium text-dark-on-danger-container outline-none focus-visible:ring-2 focus-visible:ring-neon-gold focus-visible:ring-offset-2"
                  >
                    ยืนยันคืนค่าเริ่มต้น
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmReset(false)}
                    className={`h-10 rounded-lg border ${BORDER} bg-surface px-3 text-sm ${INK} outline-none focus-visible:ring-2 focus-visible:ring-neon-gold focus-visible:ring-offset-2`}
                  >
                    ยกเลิก
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={handleResetDefaults}
                  className={`h-10 rounded-lg border ${BORDER} bg-surface px-3 text-sm ${INK} outline-none hover:bg-dark-surface-container-high focus-visible:ring-2 focus-visible:ring-neon-gold focus-visible:ring-offset-2`}
                >
                  คืนค่าเริ่มต้น
                </button>
              )}
              <button
                type="button"
                onClick={handleSave}
                disabled={saving || errors.length > 0}
                className="h-10 rounded-lg bg-dark-primary-container px-4 text-sm font-semibold text-dark-on-primary-container outline-none hover:bg-dark-primary disabled:cursor-not-allowed disabled:bg-dark-surface-container-highest disabled:text-dark-outline focus-visible:ring-2 focus-visible:ring-neon-gold focus-visible:ring-offset-2 focus-visible:ring-offset-dark-background"
              >
                {saving ? 'กำลังบันทึก…' : draft.enabled ? 'บันทึกและเปิดใช้งาน' : 'บันทึกการตั้งค่า'}
              </button>
            </div>
          </div>
          <p className={`mt-2 text-[11px] ${MUTED}`}>
            Auto ใช้ได้ทั้ง SIM และ LIVE · ค่าที่บันทึกจะถูกส่งไปกับรอบ LIVE ถัดไป
          </p>
        </footer>
      </div>
    </div>
  )
}

export default AutomationPanel
