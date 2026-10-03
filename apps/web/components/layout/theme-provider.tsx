'use client';

import * as React from 'react';
import { ThemeProvider as NextThemeProvider } from 'next-themes';

/**
 * Light and dark mode (UI 3, UI 4).
 *
 * Class-based rather than media-query based, because the tokens in globals.css
 * are redefined under `.dark` and the student can override the system choice.
 * `disableTransitionOnChange` stops every colour on screen from animating at
 * once when the theme flips — UI 35 wants subtle animation, not a wave.
 */
export function ThemeProvider({ children }: { children: React.ReactNode }): React.ReactElement {
  return (
    <NextThemeProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      disableTransitionOnChange
    >
      {children}
    </NextThemeProvider>
  );
}
