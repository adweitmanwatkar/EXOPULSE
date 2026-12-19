/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        void: '#050711',
        abyss: '#080c1a',
        panel: '#0b1122',
        cyan: {
          DEFAULT: '#35DFFF',
          soft: '#8AEBFF',
          dim: '#1B8FA8',
        },
        violet: {
          DEFAULT: '#795BFF',
          soft: '#A998FF',
          dim: '#4A38A8',
        },
        stellar: '#6EA8FF',
        frost: '#EAF2FF',
        mist: '#8D9DBE',
        line: 'rgba(128,158,214,0.14)',
      },
      fontFamily: {
        display: ['"Space Grotesk Variable"', 'Space Grotesk', 'system-ui', 'sans-serif'],
        sans: ['"Inter Variable"', 'Inter', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono Variable"', '"JetBrains Mono"', 'ui-monospace', 'monospace'],
      },
      letterSpacing: {
        hud: '0.24em',
      },
      boxShadow: {
        'cyan-line': '0 0 0 1px rgba(53,223,255,0.35), 0 0 32px -10px rgba(53,223,255,0.45)',
        'violet-line': '0 0 0 1px rgba(121,91,255,0.4), 0 0 32px -12px rgba(121,91,255,0.5)',
      },
      keyframes: {
        'pulse-soft': {
          '0%, 100%': { opacity: '1' },
          '50%': { opacity: '0.35' },
        },
        scan: {
          '0%': { transform: 'translateY(-100%)' },
          '100%': { transform: 'translateY(100%)' },
        },
        marquee: {
          '0%': { transform: 'translateX(0)' },
          '100%': { transform: 'translateX(-50%)' },
        },
        'spin-slow': {
          to: { transform: 'rotate(360deg)' },
        },
      },
      animation: {
        'pulse-soft': 'pulse-soft 2.4s ease-in-out infinite',
        scan: 'scan 4.5s linear infinite',
        marquee: 'marquee 32s linear infinite',
        'spin-slow': 'spin-slow 18s linear infinite',
      },
    },
  },
  plugins: [],
};
