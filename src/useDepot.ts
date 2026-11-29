import { useEffect, useState } from 'react'
import { clearPin, decryptDepot, loadDepotAnalysis, storePin, storedPin, WrongPinError, type DepotAnalysis, type Position } from './depot'

/** Hält das entschlüsselte Depot; null = gesperrt. */
export function useDepot() {
  const [positions, setPositions] = useState<Position[] | null>(null)
  const [analysis, setAnalysis] = useState<DepotAnalysis | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function unlock(pin: string, remember: boolean) {
    setBusy(true)
    setError('')
    try {
      setPositions(await decryptDepot(pin))
      storePin(pin, remember)
      void loadDepotAnalysis(pin).then(setAnalysis)
    } catch (e) {
      clearPin()
      setError(e instanceof WrongPinError ? 'Falscher Code' : 'Depot konnte nicht geladen werden')
    } finally {
      setBusy(false)
    }
  }

  // Gemerkten Code beim Start automatisch versuchen
  useEffect(() => {
    const pin = storedPin()
    if (pin) void unlock(pin, !!localStorage.getItem('depot-pin'))
  }, [])

  function lock() {
    clearPin()
    setPositions(null)
    setAnalysis(null)
  }

  return { positions, analysis, unlocked: positions !== null, error, busy, unlock, lock }
}
