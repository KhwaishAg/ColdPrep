import type { Metadata } from 'next';
import { ProfilePage } from '@/components/profile/profile-page';

export const metadata: Metadata = { title: 'My Placement Profile' };

export default function Page() {
  return <ProfilePage />;
}
