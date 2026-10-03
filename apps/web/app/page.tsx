import { redirect } from 'next/navigation';

/** The dashboard is the product's front door (UI 9). */
export default function RootPage(): never {
  redirect('/dashboard');
}
