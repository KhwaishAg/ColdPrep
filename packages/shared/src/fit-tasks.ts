import type { FitGap } from './fit';
import type { TaskInput } from './schemas/tasks';

/**
 * A gap in a fit check, as a task the student can do something about. The words come from the
 * check itself (the requirement the posting stated, and the suggestion the rules wrote), so
 * nothing here claims a skill the student does not have: the task is to *close* the gap, and
 * it says which requirement it is for.
 */
export function taskFromGap(
  gap: FitGap,
  context: { companyId?: string; roleTitle?: string },
): Pick<
  TaskInput,
  'title' | 'description' | 'category' | 'priority' | 'companyId' | 'estimateMinutes'
> {
  const requirement = gap.requirement.trim().replace(/\s+/g, ' ');
  const clipped = requirement.length > 150 ? `${requirement.slice(0, 147)}...` : requirement;
  const lines = [
    context.roleTitle ? `For the ${context.roleTitle} role.` : null,
    `The posting asks for: ${gap.rawText.trim() || requirement}`,
    gap.reason.trim(),
    gap.suggestion.trim(),
  ].filter((line): line is string => Boolean(line));
  return {
    title: `Close the gap: ${clipped}`,
    description: lines.join('\n\n').slice(0, 4000),
    category: 'PREPARATION',
    // A must-have the profile does not show is the one worth doing first.
    priority:
      gap.isMandatory || gap.severity === 'HIGH'
        ? 'MUST_DO'
        : gap.severity === 'MEDIUM'
          ? 'SHOULD_DO'
          : 'IF_TIME',
    companyId: context.companyId,
    estimateMinutes: gap.severity === 'HIGH' ? 90 : 45,
  };
}
