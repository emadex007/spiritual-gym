import { useSyncExternalStore, type ReactNode } from 'react'

const noop = () => () => {}

/** false while the page is first being built (on the server, and while the phone takes it over); true after.
 *  On pages opened later inside the app it's true straight away. */
export function useHydrated() {
  return useSyncExternalStore(noop, () => true, () => false)
}

/** Text that depends on the clock or the time zone ("Tomorrow 6:00 AM", "Good evening", a time of day).
 *  The server runs on UTC but people read in their own time zone (Lagos is an hour ahead), so the two can differ.
 *  This keeps the server's words until the page is ready on the phone, then shows the phone's own: no warning,
 *  no rebuilding the whole page. Pass plain text only. */
export function Local({ children, className }: { children: ReactNode; className?: string }) {
  const ready = useHydrated()
  return (
    <span key={ready ? 'client' : 'server'} className={className} suppressHydrationWarning>
      {children}
    </span>
  )
}
