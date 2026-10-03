'use client';

import * as React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { RULE_TYPE_OPTIONS, emptyDraft, optionFor, type RuleDraft } from './rule-draft';

export const selectClass =
  'h-11 w-full rounded-control border border-border bg-surface px-3 text-sm text-text focus-visible:border-primary focus-visible:outline-2 focus-visible:outline-ring';

/**
 * The two controls that make up one eligibility rule: which kind, and its value.
 * Shared by the add-drive form, where several are listed, and the single-rule
 * dialog on the drive page, so a rule is entered the same way in both.
 */
export function RuleFields({
  draft,
  onChange,
  label,
  idPrefix,
  autoFocus = false,
}: {
  draft: RuleDraft;
  onChange: (next: RuleDraft) => void;
  /** Distinguishes several rules for screen readers, e.g. "Rule 2". */
  label: string;
  idPrefix: string;
  autoFocus?: boolean;
}): React.ReactElement {
  const option = optionFor(draft.type);
  return (
    <div className="grid gap-2 sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)]">
      <select
        aria-label={`${label} kind`}
        id={`${idPrefix}-type`}
        className={selectClass}
        value={draft.type}
        autoFocus={autoFocus}
        // A value typed for one kind means nothing for another, so it is cleared.
        onChange={(e) => onChange(emptyDraft(e.target.value as RuleDraft['type']))}
      >
        {RULE_TYPE_OPTIONS.map((o) => (
          <option key={o.type} value={o.type}>
            {o.label}
          </option>
        ))}
      </select>
      {option.field ? (
        <Input
          aria-label={`${label} ${option.field.label.toLowerCase()}`}
          id={`${idPrefix}-value`}
          placeholder={option.field.placeholder}
          inputMode={option.field.inputMode}
          value={draft.value}
          onChange={(e) => onChange({ ...draft, value: e.target.value })}
        />
      ) : (
        <p className="flex h-11 items-center text-xs text-text-muted">Nothing more to fill in.</p>
      )}
    </div>
  );
}

/** A list of rules for the add-drive form. Rules are optional: some drives set none. */
export function RuleListEditor({
  drafts,
  onChange,
}: {
  drafts: RuleDraft[];
  onChange: (next: RuleDraft[]) => void;
}): React.ReactElement {
  return (
    <div className="flex flex-col gap-3">
      {drafts.map((draft, index) => (
        <div key={index} className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <RuleFields
              draft={draft}
              label={`Rule ${index + 1}`}
              idPrefix={`rule-${index}`}
              onChange={(next) => onChange(drafts.map((d, i) => (i === index ? next : d)))}
            />
          </div>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            aria-label={`Remove rule ${index + 1}`}
            onClick={() => onChange(drafts.filter((_, i) => i !== index))}
          >
            <Trash2 className="size-4" aria-hidden />
          </Button>
        </div>
      ))}
      <div>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={() =>
            onChange([...drafts, emptyDraft(drafts.length === 0 ? 'MIN_CGPA' : 'ALLOWED_BRANCHES')])
          }
        >
          <Plus className="size-3.5" aria-hidden />
          Add a rule
        </Button>
      </div>
    </div>
  );
}
