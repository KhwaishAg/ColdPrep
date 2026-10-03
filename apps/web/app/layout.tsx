import type { Metadata, Viewport } from 'next';
import { Inter } from 'next/font/google';
import { ThemeProvider } from '@/components/layout/theme-provider';
import { Toaster } from '@/components/shared/toaster';
import './globals.css';

/**
 * UI 5: Inter. `swap` so text paints in the system fallback rather than
 * invisibly, and the variable font so the 400–800 range in UI 5 comes from one
 * file instead of five weights.
 */
const inter = Inter({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-inter',
  axes: ['opsz'],
});

export const metadata: Metadata = {
  title: {
    default: 'ColdPrep',
    template: '%s · ColdPrep',
  },
  description:
    'Track campus placements, run off-campus outreach, prepare for interviews and see where your season actually stands.',
  applicationName: 'ColdPrep',
  // A productivity tool, not a page to be indexed or shared.
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  // The browser chrome follows the theme, so the status bar does not sit as a
  // white band above a dark app (UI 4).
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f8fafc' },
    { media: '(prefers-color-scheme: dark)', color: '#0b0a13' },
  ],
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <html lang="en" className={inter.variable} suppressHydrationWarning>
      <body>
        <ThemeProvider>
          {children}
          <Toaster />
        </ThemeProvider>
      </body>
    </html>
  );
}
