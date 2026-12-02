import type { Config } from 'tailwindcss';

export default {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        surface: '#000000',
        card: '#0b0b0c',
        raised: '#141416',
        elevated: '#1c1c1f',
        'pill-dark': '#28282a',
        'pill-hover': '#323234',
        outline: 'rgba(255, 255, 255, 0.12)',
        'outline-strong': 'rgba(255, 255, 255, 0.28)',
        ink: '#ffffff',
        secondary: '#d0d0d0',
        muted: '#8e8e8e',
        'nav-text': '#2e2e2e',
        emerald: '#34d399',
        'emerald-dim': 'rgba(52, 211, 153, 0.12)',
        'emerald-ink': '#6ee7b7',
        rose: '#f87171',
        'rose-dim': 'rgba(248, 113, 113, 0.12)',
        amber: '#e4e4e7',
        'amber-dim': 'rgba(255, 255, 255, 0.08)',
      },
      fontFamily: {
        sans: ['var(--font-sans)'],
        display: ['var(--font-display)'],
        mono: ['var(--font-jetbrains)', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      borderRadius: {
        card: '16px',
        control: '12px',
      },
      boxShadow: {
        nav: 'var(--nav-shadow)',
        cta: 'var(--cta-glow)',
        'cta-hover': 'var(--cta-glow-hover)',
      },
    },
  },
  plugins: [],
} satisfies Config;
