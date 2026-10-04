import type { Metadata } from 'next';
import { TasksPage } from '@/components/tasks/tasks-page';

export const metadata: Metadata = { title: 'Weekly Board' };

export default function Page() {
  return <TasksPage />;
}
