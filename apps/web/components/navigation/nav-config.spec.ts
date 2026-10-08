import { describe, expect, it } from 'vitest';
import {
  ALL_NAV_ITEMS,
  MOBILE_NAV,
  NAV_FOOTER,
  NAV_GROUPS,
  isActivePath,
  navItemForPath,
} from './nav-config';
import { icon } from '@/lib/icons';

/**
 * The Phase 0 exit condition is that every sidebar route renders inside the
 * shell. These tests hold the navigation map to UI 7 so a route cannot be
 * dropped, duplicated or left without a page by a later step.
 */
describe('navigation map', () => {
  it('has the four groups UI 7 lists, in order', () => {
    expect(NAV_GROUPS.map((group) => group.label)).toEqual([
      'Overview',
      'Placement',
      'Preparation',
      'Insights',
    ]);
  });

  it('has every item UI 7 lists, in its group', () => {
    const byGroup = Object.fromEntries(
      NAV_GROUPS.map((group) => [group.label, group.items.map((item) => item.label)]),
    );

    expect(byGroup.Overview).toEqual(['Dashboard', 'Today', 'Calendar']);
    // The Placement Inbox (UI 22) has no place in UI 7's list; it sits beside Off-Campus (D-077).
    expect(byGroup.Placement).toEqual([
      'On-Campus',
      'Off-Campus',
      'Inbox',
      'Applications',
      'Companies',
    ]);
    expect(byGroup.Preparation).toEqual(['Preparation', 'Tasks', 'Placement Memory']);
    expect(byGroup.Insights).toEqual(['Analytics']);
    expect(NAV_FOOTER.map((item) => item.label)).toEqual(['Settings', 'Integrations', 'Help']);
  });

  it('routes every item to a distinct path', () => {
    const paths = ALL_NAV_ITEMS.map((item) => item.href);
    expect(new Set(paths).size).toBe(paths.length);
    for (const path of paths) {
      expect(path).toMatch(/^\/[a-z-]+$/);
    }
  });

  it('gives every item a registered Lucide icon and a description', () => {
    for (const item of ALL_NAV_ITEMS) {
      // An unregistered name silently falls back to Circle, so compare against
      // a known-missing name to catch that rather than accept the fallback.
      expect(icon(item.iconName), item.label).not.toBe(icon('__definitely-not-an-icon__'));
      expect(item.description.length, item.label).toBeGreaterThan(10);
    }
  });

  it('points the four fixed mobile destinations at real routes (UI 34)', () => {
    expect(MOBILE_NAV.map((item) => item.label)).toEqual([
      'Home',
      'Today',
      'Applications',
      'Tasks',
    ]);
    for (const item of MOBILE_NAV) {
      expect(
        ALL_NAV_ITEMS.some((navItem) => navItem.href === item.href),
        item.href,
      ).toBe(true);
    }
  });
});

describe('isActivePath', () => {
  it('matches the section exactly and its detail routes', () => {
    expect(isActivePath('/applications', '/applications')).toBe(true);
    expect(isActivePath('/applications/abc123', '/applications')).toBe(true);
  });

  it('does not match a different section with a shared prefix', () => {
    expect(isActivePath('/applications-archive', '/applications')).toBe(false);
    expect(isActivePath('/today', '/applications')).toBe(false);
  });
});

describe('navItemForPath', () => {
  it('resolves a detail route to its section, for the breadcrumb', () => {
    expect(navItemForPath('/applications/abc123')?.label).toBe('Applications');
  });

  it('prefers the longest matching prefix', () => {
    expect(navItemForPath('/on-campus')?.label).toBe('On-Campus');
    expect(navItemForPath('/off-campus/pipeline')?.label).toBe('Off-Campus');
  });

  it('returns nothing for an unknown path rather than guessing', () => {
    expect(navItemForPath('/nowhere')).toBeUndefined();
  });
});
