import { MotionConfig } from 'framer-motion'
import { BrowserRouter, Routes, Route } from 'react-router-dom'
import { SocketProvider } from './context/SocketContext'
import ThemeApplier from './components/ThemeApplier'
import Landing from './pages/Landing/Landing'
import Dashboard from './pages/Dashboard/Dashboard'
import Display from './pages/Display/Display'
import Admin from './pages/Admin/Admin'
import Kiosk from './pages/Kiosk/Kiosk'
import Track from './pages/Track/Track'
import RequireRole from './components/RequireRole'
import KioskGate from './components/KioskGate'

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
    <SocketProvider>
      <ThemeApplier />
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/dashboard" element={<RequireRole role="operator"><Dashboard /></RequireRole>} />
          <Route path="/display" element={<RequireRole role="screen" title="Display Screen" hint="Sign in this screen once with the screen (or staff) password"><Display /></RequireRole>} />
          <Route path="/admin" element={<RequireRole role="operator"><Admin /></RequireRole>} />
          <Route path="/kiosk" element={<KioskGate><Kiosk /></KioskGate>} />
          <Route path="/track" element={<Track />} />
          <Route path="/track/:code" element={<Track />} />
        </Routes>
      </BrowserRouter>
    </SocketProvider>
    </MotionConfig>
  )
}
