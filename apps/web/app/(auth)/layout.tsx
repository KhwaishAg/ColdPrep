import * as React from 'react';

/**
 * Sign in, sign up and recovery render outside the app shell: none of them
 * should show navigation to places the visitor cannot reach yet.
 */
export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}): React.ReactElement {
  return <div className="min-h-full bg-bg">{children}</div>;
}
