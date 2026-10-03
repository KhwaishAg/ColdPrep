import type { Metadata } from 'next';
import Link from 'next/link';
import { PageHeader } from '@/components/layout/page-header';
import { Section, SectionRow, SectionStack } from '@/components/layout/section';
import { Kbd } from '@/components/ui/badge';
import { Icon } from '@/components/shared/icon';
import { ALL_NAV_ITEMS } from '@/components/navigation/nav-config';

export const metadata: Metadata = { title: 'Help' };

/**
 * UI 7 lists Help in the sidebar and no later step claims it, so it is built
 * here. It answers the two things a new student actually asks — what each
 * section is for, and what the keyboard does.
 */
export default function HelpPage(): React.ReactElement {
  return (
    <>
      <PageHeader
        title="How ColdPrep works"
        subtitle="One loop: find an opportunity, check your fit, apply or reach out, track the reply, prepare, record how it went, and let that shape the next one."
      />

      <SectionStack>
        <Section title="What each section does" iconName="Target">
          {ALL_NAV_ITEMS.map((item) => {
            return (
              <SectionRow key={item.href}>
                <Icon name={item.iconName} className="size-4 shrink-0 text-text-muted" />
                <Link
                  href={item.href}
                  className="transition-ui w-36 shrink-0 text-[13px] font-medium text-text hover:text-primary"
                >
                  {item.label}
                </Link>
                <span className="text-xs text-text-secondary">{item.description}</span>
              </SectionRow>
            );
          })}
        </Section>

        <Section
          title="Keyboard"
          iconName="Search"
          description="ColdPrep is built to be driven from the keyboard."
        >
          {SHORTCUTS.map((shortcut) => (
            <SectionRow key={shortcut.label}>
              <span className="w-44 shrink-0 text-[13px] text-text">{shortcut.label}</span>
              <span className="flex items-center gap-1">
                {shortcut.keys.map((key) => (
                  <Kbd key={key}>{key}</Kbd>
                ))}
              </span>
              {shortcut.note ? (
                <span className="ml-auto text-xs text-text-muted">{shortcut.note}</span>
              ) : null}
            </SectionRow>
          ))}
        </Section>

        <Section
          title="How your data is handled"
          iconName="ShieldCheck"
          description="The short version. Settings covers all of it."
        >
          {PRIVACY_NOTES.map((note) => (
            <SectionRow key={note.title} className="items-start">
              <div className="flex flex-col gap-0.5">
                <span className="text-[13px] font-medium text-text">{note.title}</span>
                <span className="text-xs leading-relaxed text-text-secondary">{note.body}</span>
              </div>
            </SectionRow>
          ))}
        </Section>
      </SectionStack>
    </>
  );
}

const SHORTCUTS: readonly { label: string; keys: readonly string[]; note?: string }[] = [
  { label: 'Search anything', keys: ['Ctrl', 'K'], note: '⌘ K on a Mac' },
  { label: 'Move between controls', keys: ['Tab'] },
  { label: 'Open the focused item', keys: ['Enter'] },
  { label: 'Close a dialog or panel', keys: ['Esc'] },
];

const PRIVACY_NOTES: readonly { title: string; body: string }[] = [
  {
    title: 'Nothing is emailed without you',
    body: 'Every send asks you to confirm immediately beforehand, and you see the exact text that will go out.',
  },
  {
    title: 'Only the mail ColdPrep needs',
    body: 'When you connect a mailbox, ColdPrep reads the threads it started so it can match replies. Not your inbox.',
  },
  {
    title: 'Suggestions stay suggestions',
    body: 'A suggested status change or a drafted email is a draft until you accept it. You can edit or delete any of it.',
  },
  {
    title: 'You can take it all back',
    body: 'Disconnect an account and the stored tokens are deleted. Export or delete your data from Settings at any time.',
  },
];
