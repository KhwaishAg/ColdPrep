import type { Metadata } from 'next';
import { MemoryPage } from '@/components/memory/memory-page';

export const metadata: Metadata = { title: 'Placement Memory' };

export default function Page() {
  return <MemoryPage />;
}
