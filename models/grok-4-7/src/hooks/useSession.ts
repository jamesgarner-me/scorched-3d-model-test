import { useSyncExternalStore } from 'react'
import { session, type SessionSnapshot } from '../game/session'

export function useSession(): SessionSnapshot {
  return useSyncExternalStore(
    (fn) => session.subscribe(fn),
    () => session.snapshot(),
    () => session.snapshot(),
  )
}
