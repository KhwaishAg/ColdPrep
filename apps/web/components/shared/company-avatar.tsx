'use client';

import * as React from 'react';
import * as AvatarPrimitive from '@radix-ui/react-avatar';
import { cn, avatarTint, initials } from '@/lib/utils';

/**
 * UI 33: the real logo where one is permitted and available, otherwise the
 * company's initials in a clean avatar. Explicitly not a random placeholder
 * image — a wrong logo is worse than no logo.
 *
 * The initials fallback renders immediately and the logo replaces it when it
 * loads, so a slow or broken image never leaves a hole in a list.
 */
export interface CompanyAvatarProps {
  name: string;
  logoUrl?: string | null;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZES = {
  sm: 'size-6 text-[10px] rounded-[5px]',
  md: 'size-8 text-[11px] rounded-[7px]',
  lg: 'size-10 text-xs rounded-[9px]',
} as const;

export function CompanyAvatar({
  name,
  logoUrl,
  size = 'md',
  className,
}: CompanyAvatarProps): React.ReactElement {
  return (
    <AvatarPrimitive.Root
      className={cn(
        'relative flex shrink-0 overflow-hidden select-none',
        'ring-1 ring-border ring-inset',
        SIZES[size],
        className,
      )}
    >
      {logoUrl ? (
        <AvatarPrimitive.Image
          src={logoUrl}
          alt=""
          className="aspect-square size-full bg-surface object-contain"
        />
      ) : null}
      <AvatarPrimitive.Fallback
        delayMs={logoUrl ? 120 : 0}
        className={cn('flex size-full items-center justify-center font-semibold', avatarTint(name))}
      >
        {initials(name)}
      </AvatarPrimitive.Fallback>
    </AvatarPrimitive.Root>
  );
}

/** The signed-in student's avatar, for the top bar (UI 8). */
export function UserAvatar({
  name,
  imageUrl,
  className,
}: {
  name: string;
  imageUrl?: string | null;
  className?: string;
}): React.ReactElement {
  return (
    <AvatarPrimitive.Root
      className={cn('relative flex size-7 shrink-0 overflow-hidden rounded-full', className)}
    >
      {imageUrl ? (
        <AvatarPrimitive.Image src={imageUrl} alt="" className="aspect-square size-full" />
      ) : null}
      <AvatarPrimitive.Fallback
        className="flex size-full items-center justify-center bg-accent-surface text-[11px] font-semibold text-primary"
        delayMs={imageUrl ? 120 : 0}
      >
        {initials(name)}
      </AvatarPrimitive.Fallback>
    </AvatarPrimitive.Root>
  );
}
