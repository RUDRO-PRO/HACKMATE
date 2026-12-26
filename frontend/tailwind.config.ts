import type { Config } from 'tailwindcss';

export default {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        surface: '#FAF9F5', card: '#FFFFFF', raised: '#FAF9F5', elevated: '#fff1e4',
        'pill-dark': '#111111', 'pill-hover': '#333333', outline: '#bab5ab', 'outline-strong': '#111111', ink: '#111111',
        secondary: '#57534E', muted: '#57534E', 'nav-text': '#111111', signal:'#F15A14',
        emerald: '#15803D', 'emerald-dim': '#edf9ef', 'emerald-ink': '#116731',
        rose: '#9f2412', 'rose-dim': '#ffedea', amber: '#803600', 'amber-dim': '#fff2d5',
      },
      fontFamily: {
        sans: ['var(--font-sans)'],
        display: ['var(--font-display)'],
        mono: ['var(--font-code)', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      borderRadius: {
        card: 'var(--panel-radius)',
        control: 'var(--control-radius)',
      },
      boxShadow: {
        nav: 'var(--nav-shadow)',
        cta: 'var(--cta-shadow)',
        'cta-hover': 'var(--cta-shadow-hover)',
      },
    },
  },
  plugins: [],
} satisfies Config;
