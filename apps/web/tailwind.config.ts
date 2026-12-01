import type { Config } from 'tailwindcss';
export default {
  content: ['./src/**/*.{ts,tsx}'],
  theme: { extend: {
    colors: {
      surface: '#09090B', card: '#121216', raised: '#1C1B1D', outline: '#252529',
      ink: '#F4F4F5', muted: '#A1A1AA', amber: '#F59E0B', emerald: '#10B981', rose: '#EF4444',
      'amber-dim': '#2A1700', 'emerald-dim': '#002113', 'emerald-ink': '#4EDEA3', 'rose-dim': '#410004',
    },
    fontFamily: { sans: ['var(--font-jakarta)', 'sans-serif'], mono: ['var(--font-jetbrains)', 'monospace'] },
    borderRadius: { card: '16px', control: '12px' },
  } },
  plugins: [],
} satisfies Config;
