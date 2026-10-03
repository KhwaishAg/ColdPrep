import { createElement } from 'react';
import type { LucideProps } from 'lucide-react';
import { icon as resolveIcon } from '@/lib/icons';

/**
 * Renders a Lucide icon by name (UI 32).
 *
 * Icons arrive as names because a status's label, icon and tone travel together
 * from the shared package (UI 46), so the component has to be looked up at
 * render time.
 *
 * `createElement` rather than assigning to a capitalised local and writing
 * `<Icon />`: React's `static-components` rule reads that as defining a
 * component during render, which resets state on every render. Selecting an
 * existing component from a registry is safe, but doing it in one place with
 * `createElement` keeps the pattern out of every call site rather than
 * suppressing the rule in each of them.
 */
export interface IconProps extends Omit<LucideProps, 'ref'> {
  /** Lucide icon name, as the icon registry knows it. */
  name: string;
}

export function Icon({ name, ...props }: IconProps): React.ReactElement {
  return createElement(resolveIcon(name), { 'aria-hidden': true, ...props });
}
