const icons = {
  pause: <path strokeWidth="4.5" strokeLinecap="butt" d="M8 4v16m8-16v16" />,
  sound: (
    <>
      <path fill="currentColor" stroke="none" d="M2 9h4l6-5v16l-6-5H2z" />
      <path d="M15 8a5.5 5.5 0 0 1 0 8m3-11a9.5 9.5 0 0 1 0 14" />
    </>
  ),
  mute: (
    <>
      <path fill="currentColor" d="M2 9h4l6-5v16l-6-5H2z" />
      <path d="m16 9 6 6m-6 0 6-6" />
    </>
  ),
  wind: <path d="M2 8h10a3 3 0 1 0-3-3M1 12h18a3 3 0 1 0-2.8-4M4 16h10a3 3 0 1 1-3 3" />,
  globe: (
    <>
      <circle cx="12" cy="12" r="10" />
      <ellipse cx="12" cy="12" rx="4.5" ry="10" />
      <path d="M2 12h20M4 6.2q8 4 16 0M4 17.8q8-4 16 0" />
    </>
  ),
  bearing: (
    <>
      <circle cx="12" cy="12" r="8" />
      <path d="M1 12h6m10 0h6M12 1v6m0 10v6" />
      <circle cx="12" cy="12" r="1.1" />
    </>
  ),
  elevation: <path d="M2 20 19 3m-6 0h6v6M2 20h20m-9 0a11 11 0 0 0-3-8" />,
  power: <path fill="currentColor" d="M14 2 4 14h7l-1 8 10-12h-7z" />,
  mouse: (
    <>
      <rect x="5" y="2" width="14" height="20" rx="7" />
      <path d="M5 10h14M12 2v8" />
    </>
  ),
  wheel: (
    <>
      <rect x="5" y="2" width="14" height="20" rx="7" />
      <path d="M12 6v5" strokeWidth="3" />
    </>
  ),
  left: <path d="M20 12H4m7-7-7 7 7 7" />,
  chevron: <path d="m9 5 7 7-7 7" />,
  check: <path d="m4 13 5 5L20 6" />,
  close: <path d="M5 5l14 14M19 5 5 19" />,
}
export function Icon({ name }: { name: keyof typeof icons }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="24"
      height="24"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
      aria-hidden="true"
    >
      {icons[name]}
    </svg>
  )
}
export function TankIcon() {
  return (
    <svg viewBox="0 0 44 28" fill="currentColor" aria-hidden="true">
      <path d="M5 14h27l4 4H1zM10 12V7l4-3h9l5 5v3zm16-4 15-6 1 3-15 6zM16 1h5v2h-5z" />
      <rect x="3" y="19" width="31" height="8" rx="4" />
      {[8, 15, 22, 29].map((x) => (
        <circle key={x} cx={x} cy="23" r="2.25" fill="#0a1120" />
      ))}
    </svg>
  )
}
export function Logo() {
  return (
    <div className="logo">
      <svg viewBox="0 0 64 60" fill="currentColor" aria-hidden="true">
        <path d="M12 32a20 20 0 0 1 31-19q-7 10-31 19m4 10Q37 35 52 20a20 20 0 0 1-36 22" />
        <path d="M12 23C-12 43 8 42 32 28 55 15 68 0 46 9 78-1 61 20 34 34 5 49-12 47 12 23" />
        <path d="m13 4 1.6 5L20 11l-5.4 1.6L13 18l-1.6-5.4L6 11l5.4-2zM51 41l1.6 5L58 48l-5.4 1.6L51 55l-1.6-5.4L44 48l5.4-2z" />
      </svg>
      <div>
        Planetary
        <br />
        <em>Artillery</em>
      </div>
    </div>
  )
}
