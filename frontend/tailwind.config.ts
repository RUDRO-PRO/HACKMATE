import type { Config } from 'tailwindcss';

export default {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        surface: '#080808',
        card: '#111111',
        raised: '#191919',
        elevated: '#1c1c1c',
        'pill-dark': '#242424',
        'pill-hover': '#303030',
        outline: 'rgba(255, 255, 255, 0.12)',
        'outline-strong': 'rgba(255, 255, 255, 0.28)',
        ink: '#ffffff',
        secondary: '#d0d0d0',
        muted: '#ababab',
        'nav-text': '#2e2e2e',
        emerald: '#e4e4e7',
        'emerald-dim': 'rgba(255, 255, 255, 0.09)',
        'emerald-ink': '#fafafa',
        rose: '#f4f4f5',
        'rose-dim': 'rgba(255, 255, 255, 0.05)',
        amber: '#e4e4e7',
        'amber-dim': 'rgba(255, 255, 255, 0.08)',
      },
      fontFamily: {
        sans: ['var(--font-sans)'],
        display: ['var(--font-display)'],
        mono: ['var(--font-jetbrains)', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      borderRadius: {
        card: 'var(--panel-radius)',
        control: 'var(--control-radius)',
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
