import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import './index.css'

const root = createRoot(document.getElementById('root')!)

// The popup window must not load the app itself, or it would start a second reminder scheduler.
if (window.location.hash === '#popup') {
  void import('./desktop/Popup').then(({ Popup }) => root.render(<StrictMode><Popup /></StrictMode>))
} else {
  void import('./App.tsx').then(({ default: App }) => root.render(
    <StrictMode>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </StrictMode>,
  ))
}
