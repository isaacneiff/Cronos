interface CronosLogoProps {
  className?: string;
}

export function CronosLogo({ className = 'h-7 w-7' }: CronosLogoProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 40 40"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <circle cx="20" cy="20" r="15" stroke="rgba(255,255,255,0.18)" strokeWidth="2.5" />
      <path
        d="M20 5 A15 15 0 1 1 7.6 28.4"
        stroke="#E5484D"
        strokeWidth="2.8"
        strokeLinecap="round"
      />
      <path d="M16.5 13.5 L26.5 20 L16.5 26.5 Z" fill="#F4F5F7" />
      <circle cx="20" cy="5" r="2.2" fill="#E5484D" />
    </svg>
  );
}
