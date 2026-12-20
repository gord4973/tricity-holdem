import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/outfit/400.css'
import '@fontsource/outfit/600.css'
import '@fontsource/outfit/700.css'
import '@fontsource/jetbrains-mono/500.css'
import { App } from './App'
import './index.css'

const root = document.getElementById('root')
if (root) createRoot(root).render(<StrictMode><App /></StrictMode>)

// Embedded under /host/dj/. Do not register a service worker: a root-scoped
// worker would intercept /, /club, and /host/karaoke.
