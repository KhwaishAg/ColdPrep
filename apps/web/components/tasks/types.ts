import type { TaskCategory, TaskPriority, TaskStatus } from '@coldprep/shared';

export interface TaskLabelRow {
  id: string;
  name: string;
  tone: string;
}

export interface TaskRow {
  id: string;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  category: TaskCategory;
  estimateMinutes: number | null;
  dueAt: string | null;
  completedAt: string | null;
  sortOrder: number;
  columnId: string | null;
  labels: TaskLabelRow[];
  company: { id: string; name: string; logoUrl: string | null } | null;
  application: {
    id: string;
    opportunity: { title: string; company: { id: string; name: string; logoUrl: string | null } };
  } | null;
  topic: { id: string; name: string; category: string } | null;
  column: { id: string; name: string; isDoneColumn: boolean; isTodayColumn: boolean } | null;
  /** Made from a suggestion the student took, not typed in (FR-064). */
  isAiSuggested?: boolean;
  /** Today list only: open and due before today began. */
  overdue?: boolean;
}

export interface ColumnRow {
  id: string;
  name: string;
  sortOrder: number;
  isDoneColumn: boolean;
  isTodayColumn: boolean;
  wipLimit: number | null;
  tasks: TaskRow[];
}

export interface BoardData {
  id: string;
  name: string;
  columns: ColumnRow[];
  labels: TaskLabelRow[];
}

export interface TodayData {
  date: string;
  progress: { done: number; total: number };
  overdue: number;
  groups: Record<TaskPriority, TaskRow[]>;
}

/** The company a task is about: linked directly, or through its application. */
export function companyOf(task: Pick<TaskRow, 'company' | 'application'>): string | null {
  return task.company?.name ?? task.application?.opportunity.company.name ?? null;
}

/** The end of a local calendar day (`YYYY-MM-DD`), as the instant the API stores a due date as. */
export function endOfLocalDay(date: string): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return new Date(y, m - 1, d, 23, 59, 0, 0).toISOString();
}

/** `YYYY-MM-DD` of an instant in the student's own zone, for a date input. */
export function localDateInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
