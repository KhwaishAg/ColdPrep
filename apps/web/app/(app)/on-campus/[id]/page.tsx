import type { Metadata } from 'next';
import { DriveDetailPage } from '@/components/campus/drive-detail';

export const metadata: Metadata = { title: 'Campus drive' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <DriveDetailPage id={id} />;
}
