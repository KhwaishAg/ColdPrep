import type { Metadata } from 'next';
import { PreparationHub } from '@/components/preparation/preparation-hub';

export const metadata: Metadata = { title: 'Preparation Hub' };

export default function Page() {
  return <PreparationHub />;
}
