export function Logo({ small = false }: { small?: boolean }) {
  return (
    <span className={`logo ${small ? 'logo-small' : ''}`}>
      <svg viewBox="0 0 64 64" width={small ? 28 : 34} height={small ? 28 : 34} aria-hidden>
        <rect width="64" height="64" rx="14" fill="#0F5257" />
        <path d="M16 34 32 20l16 14v14a2 2 0 0 1-2 2H18a2 2 0 0 1-2-2z" fill="#fff" />
        <rect x="27" y="35" width="10" height="15" rx="2" fill="#FFD43B" />
      </svg>
      <span className="logo-word">HomeStretch</span>
    </span>
  )
}
