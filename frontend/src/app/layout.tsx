import Interactions from '@/components/Interactions';
import type { Metadata, Viewport } from 'next';
import './globals.css';
import '@fontsource-variable/plus-jakarta-sans';
import '@fontsource/ibm-plex-mono/latin-400.css';
import '@fontsource/ibm-plex-mono/latin-600.css';
import SwRegister from '@/components/SwRegister';
import CustomSwordCursor from '@/components/CustomSwordCursor';
import { InitialSplashLoader } from '@/components/HackMateLoader';

export const viewport: Viewport = {
  themeColor: '#FAF9F5',
};

export const metadata: Metadata = {
  title: 'HackMate — Hackathon Judging',
  description: 'Multi-round hackathon judging, mentor check-ins, verified staff, and private team scorecards.',
  manifest: '/manifest.webmanifest',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'HackMate',
  },
  icons: {
    icon: [
      { url: '/icon.svg', type: 'image/svg+xml' },
      { url: '/favicon.svg', type: 'image/svg+xml' },
      { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
    ],
    shortcut: '/favicon.svg',
    apple: [{ url: '/icons/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body><SwRegister /><InitialSplashLoader /><CustomSwordCursor /><Interactions />{children}</body>
    </html>
  );
}
