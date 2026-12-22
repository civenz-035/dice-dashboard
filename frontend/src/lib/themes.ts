export const THEME_IDS = ['midnight', 'ember', 'jade', 'sakura', 'daylight'] as const

export type ThemeId = (typeof THEME_IDS)[number]

export type ThemeMeta = {
  id: ThemeId
  name: string
  tagline: string
  mode: 'dark' | 'light'
}

export const DEFAULT_THEME: ThemeId = 'midnight'

export const THEMES: ThemeMeta[] = [
  {
    id: 'midnight',
    name: 'Midnight Obsidian',
    tagline: 'คลาสสิกดำ-นีออนไซอัน',
    mode: 'dark',
  },
  {
    id: 'ember',
    name: 'Ember Forge',
    tagline: 'โทนถ่านร้อน-ส้มทอง',
    mode: 'dark',
  },
  {
    id: 'jade',
    name: 'Jade Terminal',
    tagline: 'เขียวเทอร์มินัลคมชัด',
    mode: 'dark',
  },
  {
    id: 'sakura',
    name: 'Sakura Dusk',
    tagline: 'ม่วงชมพูยามค่ำ',
    mode: 'dark',
  },
  {
    id: 'daylight',
    name: 'Paper Daylight',
    tagline: 'กระดาษสว่าง อ่านสบาย',
    mode: 'light',
  },
]

export function isThemeId(value: unknown): value is ThemeId {
  return typeof value === 'string' && (THEME_IDS as readonly string[]).includes(value)
}

export function resolveTheme(value: unknown): ThemeId {
  return isThemeId(value) ? value : DEFAULT_THEME
}

export function themeMeta(id: ThemeId): ThemeMeta {
  return THEMES.find((theme) => theme.id === id) ?? THEMES[0]
}

export function applyTheme(id: ThemeId): void {
  if (typeof document === 'undefined') return
  const theme = themeMeta(id)
  const root = document.documentElement
  root.dataset.theme = theme.id
  root.style.colorScheme = theme.mode
  const meta = document.querySelector('meta[name="theme-color"]')
  if (meta) {
    const surface = getComputedStyle(root).getPropertyValue('--dl-dark-surface').trim()
    if (/^\d+\s+\d+\s+\d+$/.test(surface)) {
      meta.setAttribute('content', `rgb(${surface.split(/\s+/).join(', ')})`)
    }
  }
}
