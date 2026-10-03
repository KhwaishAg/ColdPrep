import * as React from 'react';

/**
 * Onboarding renders outside the app shell (UI §44): a new student should see
 * one task, not a sidebar full of places that are still empty.
 */
export default function FlowLayout({
  children,
}: {
  children: React.ReactNode;
}): React.ReactElement {
  return <div className="min-h-full overflow-y-auto bg-bg">{children}</div>;
}
