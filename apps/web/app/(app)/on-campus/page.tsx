import type { Metadata } from 'next';
import { OnCampusPage } from '@/components/campus/on-campus-page';

export const metadata: Metadata = { title: 'On-Campus' };

export default function Page() {
  return <OnCampusPage />;
}
