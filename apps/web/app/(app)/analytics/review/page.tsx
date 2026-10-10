import type { Metadata } from 'next';
import { WeeklyReviewPage } from '@/components/analytics/weekly-review';

export const metadata: Metadata = { title: 'Weekly review' };

export default function Page() {
  return <WeeklyReviewPage />;
}
