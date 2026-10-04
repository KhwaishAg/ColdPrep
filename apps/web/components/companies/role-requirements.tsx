import * as React from 'react';
import { Badge } from '@/components/ui/badge';
import { AiMark } from '@/components/ai/ai-mark';

export interface RequirementRow {
  id: string;
  label: string | null;
  rawText: string;
  kind: string;
  isMandatory: boolean;
  minYears: string | number | null;
  skill: { id: string; name: string } | null;
}

function Group({
  title,
  rows,
}: {
  title: string;
  rows: RequirementRow[];
}): React.ReactElement | null {
  if (rows.length === 0) return null;
  return (
    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
      <span className="w-20 shrink-0 text-xs text-text-muted">{title}</span>
      <ul className="flex flex-1 flex-wrap gap-1.5">
        {rows.map((r) => (
          <li key={r.id}>
            {/* The posting's own wording is one hover or focus away (FR-021). */}
            <Badge
              appearance={r.skill ? 'soft' : 'outline'}
              tone={r.skill ? 'info' : 'neutral'}
              title={`From the posting: “${r.rawText}”`}
              tabIndex={0}
            >
              {r.label ?? r.rawText}
              {r.minYears ? ` · ${Number(r.minYears)}+ yrs` : ''}
            </Badge>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * A role's requirements as the posting stated them (FR-022, UI 19).
 *
 * "Required" and "Nice to have" are separate groups rather than separate
 * colours. A skill that matched the catalogue is tinted and one that did not is
 * outlined, and the legend line says so, so neither is shown by colour alone.
 */
export function RoleRequirements({
  rows,
  summary,
}: {
  rows: RequirementRow[];
  summary?: string | null;
}): React.ReactElement | null {
  if (rows.length === 0 && !summary) return null;
  const required = rows.filter((r) => r.isMandatory);
  const optional = rows.filter((r) => !r.isMandatory);
  const mapped = rows.filter((r) => r.skill).length;
  return (
    <div className="flex flex-col gap-2 pt-2">
      {summary ? (
        <p className="text-xs leading-relaxed text-text-secondary">
          <AiMark label="AI summary" size="xs" className="mr-1.5" />
          {summary}
        </p>
      ) : null}
      <Group title="Required" rows={required} />
      <Group title="Nice to have" rows={optional} />
      {rows.length > 0 ? (
        <p className="text-[11px] text-text-muted">
          {mapped} of {rows.length} match skills ColdPrep knows (shaded). Hover a requirement to see
          the posting’s own words.
        </p>
      ) : null}
    </div>
  );
}
