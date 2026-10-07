import type { Metadata } from 'next';
import { Composer } from '@/components/outreach/composer';

export const metadata: Metadata = { title: 'Email draft' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <Composer id={id} />;
}
