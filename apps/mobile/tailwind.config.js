module.exports = {
  content: ['./app/**/*.{ts,tsx}', './src/**/*.{ts,tsx}'],
  presets: [require('nativewind/preset')],
  theme: {
    extend: {
      colors: {
        surface: '#09090B', card: '#121216', raised: '#1C1B1D', outline: '#252529',
        ink: '#F4F4F5', muted: '#A1A1AA', amber: '#F59E0B', emerald: '#10B981', rose: '#EF4444',
        'emerald-dim': '#002113', 'emerald-ink': '#4EDEA3', 'rose-dim': '#410004', 'rose-ink': '#FFB3AD',
      },
      fontFamily: {
        body: ['PlusJakartaSans_400Regular'], label: ['PlusJakartaSans_600SemiBold'],
        title: ['PlusJakartaSans_700Bold'], display: ['PlusJakartaSans_800ExtraBold'],
        mono: ['JetBrainsMono_600SemiBold'],
      },
      borderRadius: { card: '16px', control: '12px' },
    },
  },
  plugins: [],
};
