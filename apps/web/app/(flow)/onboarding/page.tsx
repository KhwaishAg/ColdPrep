import type { Metadata } from 'next';
import { OnboardingFlow } from '@/components/onboarding/onboarding-flow';

export const metadata: Metadata = { title: 'Set up ColdPrep' };

export default function Page() {
  return <OnboardingFlow />;
}
