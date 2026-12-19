interface BrandMarkProps {
  className?: string;
}

export default function BrandMark({ className = 'h-7 w-7' }: BrandMarkProps) {
  return (
    <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
      <circle cx="20" cy="20" r="6.2" fill="#35DFFF" />
      <circle cx="20" cy="20" r="6.2" fill="url(#brandCore)" />
      <ellipse
        cx="20"
        cy="20"
        rx="17"
        ry="7.2"
        transform="rotate(-28 20 20)"
        stroke="#8AEBFF"
        strokeOpacity="0.75"
        strokeWidth="1.1"
      />
      <ellipse
        cx="20"
        cy="20"
        rx="17"
        ry="7.2"
        transform="rotate(38 20 20)"
        stroke="#9D8BFF"
        strokeOpacity="0.55"
        strokeWidth="1"
      />
      <circle cx="34.3" cy="13.3" r="1.9" fill="#EAFAFF" />
      <circle cx="7.4" cy="28.2" r="1.5" fill="#A998FF" />
      <defs>
        <radialGradient id="brandCore" cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(18 18) rotate(48) scale(9)">
          <stop stopColor="#EAFAFF" stopOpacity="0.9" />
          <stop offset="1" stopColor="#35DFFF" stopOpacity="0" />
        </radialGradient>
      </defs>
    </svg>
  );
}
