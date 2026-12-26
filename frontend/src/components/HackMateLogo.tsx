interface HackMateLogoProps {
  size?: number;
  className?: string;
}

export default function HackMateLogo({ size = 36, className }: HackMateLogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={className}
    >
      <rect x="4" y="4" width="30" height="30" rx="8" fill="#111111" />
      <rect
        x="2"
        y="2"
        width="30"
        height="30"
        rx="8"
        fill="#F15A14"
        stroke="#111111"
        strokeWidth="2.5"
      />
      {/* Left H stem + crossbar */}
      <path d="M6.3 10.5H9.6V23.5H6.3V10.5Z" fill="#111111" />
      <path d="M9.6 15.6H14.2V18.4H9.6V15.6Z" fill="#111111" />
      {/* Shared angled code-slash / divider */}
      <path d="M12.3 23.5L15.9 10.5H19.1L15.5 23.5H12.3Z" fill="#FFFFFF" />
      {/* Right M monogram */}
      <path
        d="M19.3 10.5H21.9L23.7 16.4L25.5 10.5H28.1V23.5H25.2V16.6L23.7 21.3L22.2 16.6V23.5H19.3V10.5Z"
        fill="#111111"
      />
    </svg>
  );
}
