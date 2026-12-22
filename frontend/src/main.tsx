import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.tsx'
import { loadSettings } from './lib/settings'
import { applyTheme } from './lib/themes'
import './index.css'
import './themes.css'

applyTheme(loadSettings().theme)

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)