/**
 * The navigation map, exactly as UI 7 lists it: four groups, then the bottom
 * cluster. One definition drives the sidebar, the mobile bar, the breadcrumb
 * and the command palette, so a route cannot appear in one and be missing from
 * another.
 *
 * UI 7 also says not to put an icon beside every tiny item. The compromise
 * here: every item has an icon because the mobile bar and the palette need
 * one, and the sidebar renders icons only for the group's primary items —
 * which is what `showIcon` controls.
 */

export interface NavItem {
  readonly label: string;
  readonly href: string;
  /** Lucide icon name, resolved through the icon registry (UI 32). */
  readonly iconName: string;
  /** Whether the sidebar draws the icon. UI 7 wants restraint here. */
  readonly showIcon?: boolean;
  /** Breadcrumb text when it should differ from the sidebar label. */
  readonly title?: string;
  /** One line for the command palette and the help page. */
  readonly description: string;
}

export interface NavGroup {
  readonly label: string;
  readonly items: readonly NavItem[];
}

export const NAV_GROUPS: readonly NavGroup[] = [
  {
    label: 'Overview',
    items: [
      {
        label: 'Dashboard',
        href: '/dashboard',
        iconName: 'Target',
        showIcon: true,
        title: 'Placement Dashboard',
        description: 'What is happening, what needs you, and what to do today',
      },
      {
        label: 'Today',
        href: '/today',
        iconName: 'CheckSquare',
        showIcon: true,
        description: 'Your tasks for today, grouped by how much they matter',
      },
      {
        label: 'Calendar',
        href: '/calendar',
        iconName: 'CalendarDays',
        showIcon: true,
        description: 'Talks, assessments, interviews and deadlines',
      },
    ],
  },
  {
    label: 'Placement',
    items: [
      {
        label: 'On-Campus',
        href: '/on-campus',
        iconName: 'School',
        showIcon: true,
        description: 'Campus drives, eligibility and process stages',
      },
      {
        label: 'Off-Campus',
        href: '/off-campus',
        iconName: 'Globe',
        showIcon: true,
        description: 'Your outreach pipeline, companies and contacts',
      },
      {
        label: 'Inbox',
        href: '/inbox',
        iconName: 'Inbox',
        showIcon: true,
        title: 'Placement Inbox',
        description: 'Replies to your emails, and what each one means',
      },
      {
        label: 'Applications',
        href: '/applications',
        iconName: 'Briefcase',
        showIcon: true,
        title: 'Applications',
        description: 'Every application, on-campus and off, in one list',
      },
      {
        label: 'Companies',
        href: '/companies',
        iconName: 'Building2',
        showIcon: true,
        description: 'Companies you are tracking, with research and fit',
      },
    ],
  },
  {
    label: 'Preparation',
    items: [
      {
        label: 'Preparation',
        href: '/preparation',
        iconName: 'BookOpen',
        showIcon: true,
        title: 'Preparation Hub',
        description: 'Plans and topic progress for what is coming up',
      },
      {
        label: 'Tasks',
        href: '/tasks',
        iconName: 'KanbanSquare',
        showIcon: true,
        title: 'Weekly Board',
        description: 'Your week as a board you can drag through',
      },
      {
        label: 'Placement Memory',
        href: '/memory',
        iconName: 'Telescope',
        showIcon: true,
        description: 'What was asked, what went wrong, what you learned',
      },
    ],
  },
  {
    label: 'Insights',
    items: [
      {
        label: 'Analytics',
        href: '/analytics',
        iconName: 'ChartNoAxesColumn',
        showIcon: true,
        title: 'Placement Analytics',
        description: 'Conversion rates, activity and what your data says',
      },
    ],
  },
];

/** UI 7 bottom cluster. */
export const NAV_FOOTER: readonly NavItem[] = [
  {
    label: 'Settings',
    href: '/settings',
    iconName: 'Settings',
    showIcon: true,
    description: 'Profile, email, calendar, notifications, AI and privacy',
  },
  {
    label: 'Integrations',
    href: '/integrations',
    iconName: 'Plug',
    showIcon: true,
    description: 'Connect Gmail, Outlook and your calendar',
  },
  {
    label: 'Help',
    href: '/help',
    iconName: 'HelpCircle',
    showIcon: true,
    description: 'How ColdPrep works, and keyboard shortcuts',
  },
];

/** UI 34: the five mobile destinations. "More" opens the rest in a sheet. */
export const MOBILE_NAV: readonly { label: string; href: string; iconName: string }[] = [
  { label: 'Home', href: '/dashboard', iconName: 'Target' },
  { label: 'Today', href: '/today', iconName: 'CheckSquare' },
  { label: 'Applications', href: '/applications', iconName: 'Briefcase' },
  { label: 'Tasks', href: '/tasks', iconName: 'KanbanSquare' },
];

export const ALL_NAV_ITEMS: readonly NavItem[] = [
  ...NAV_GROUPS.flatMap((group) => group.items),
  ...NAV_FOOTER,
];

/**
 * The nav item for a pathname, matching the longest prefix so a detail route
 * like `/applications/abc` still highlights Applications and reads the right
 * breadcrumb.
 */
export function navItemForPath(pathname: string): NavItem | undefined {
  return [...ALL_NAV_ITEMS]
    .filter((item) => pathname === item.href || pathname.startsWith(`${item.href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0];
}

export function isActivePath(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}
