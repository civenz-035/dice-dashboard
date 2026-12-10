/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        background: '#0a0d14',
        surface: '#111622',
        card: '#161d2e',
        accent: '#6B8CFF',
        accent2: '#a78bfa',
        success: '#34d399',
        danger: '#f87171',
        warning: '#fb923c',
        text: '#e2e8f0',
        muted: '#7d8aa5',
        border: 'rgba(99,120,200,0.18)'
      },
      borderRadius: {
        'lg': '12px',
      },
      animation: {
        'pulse-slow': 'pulse 3s cubic-bezier(0.4, 0, 0.6, 1) infinite',
        'blink': 'blink 2s infinite',
      },
      keyframes: {
        blink: {
          '50%': { opacity: '0.35' }
        }
      }
    },
  },
  plugins: [],
}