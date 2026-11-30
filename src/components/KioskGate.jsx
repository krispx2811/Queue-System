import { useSocket } from '../context/SocketContext'
import RequireRole from './RequireRole'

// The kiosk is open by default. Set KIOSK_REQUIRE_LOGIN=true on the server to
// allow tickets only from signed-in kiosk devices.
export default function KioskGate({ children }) {
  const { state } = useSocket()
  if (!state.kioskRequiresLogin) return children
  return <RequireRole role="kiosk" title="Kiosk" hint="Sign in this kiosk once with the kiosk password">{children}</RequireRole>
}
