import type { Metadata } from 'next';
import { OffCampusPage } from '@/components/off-campus/off-campus-page';

export const metadata: Metadata = { title: 'Off-Campus' };

export default function Page() {
  return <OffCampusPage />;
}
