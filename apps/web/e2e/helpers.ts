import type { Page } from '@playwright/test';

const API = process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://localhost:4000';

/**
 * Marks onboarding finished for the signed-in student, through the API.
 *
 * Sign-up now lands on onboarding (UI 44) and the dashboard sends anyone who has
 * not finished it back there, so specs that are about something else need a way
 * past it. The onboarding flow itself is exercised end to end in
 * onboarding.spec.ts.
 */
export async function completeOnboarding(page: Page): Promise<void> {
  const response = await page.request.put(`${API}/me/profile/onboarding`, {
    data: { step: 4, completed: true },
  });
  if (!response.ok()) throw new Error(`onboarding API returned ${response.status()}`);
}
