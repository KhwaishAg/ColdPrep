import type { Metadata } from 'next';
import { ApplicationDetail } from '@/components/applications/application-detail';

export const metadata: Metadata = { title: 'Application' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ApplicationDetail id={id} />;
}
