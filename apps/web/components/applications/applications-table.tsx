'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  type ColumnDef,
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  type SortingState,
  useReactTable,
} from '@tanstack/react-table';
import { ArrowDown, ArrowUp, ChevronsUpDown } from 'lucide-react';
import { CHANNEL_LABELS, STAGE_LABELS } from '@coldprep/shared';
import { cn } from '@/lib/utils';
import { countdown } from '@/lib/format';
import { CompanyAvatar } from '@/components/shared/company-avatar';
import { StatusBadge } from '@/components/shared/status-badge';
import type { ApplicationRow } from './types';

/**
 * The applications CRM table (UI §17, TanStack Table).
 *
 * Semantic `<table>` with sortable headers announced through `aria-sort`
 * (UI §46). The company cell is a real link, so the row is reachable and
 * openable from the keyboard; clicking anywhere else on the row opens it too,
 * which keeps "open an application" to one step (NFR-011).
 */
export function ApplicationsTable({ rows }: { rows: ApplicationRow[] }): React.ReactElement {
  const router = useRouter();
  const [sorting, setSorting] = React.useState<SortingState>([
    { id: 'lastActivityAt', desc: true },
  ]);

  const columns = React.useMemo<ColumnDef<ApplicationRow>[]>(
    () => [
      {
        id: 'company',
        header: 'Company',
        accessorFn: (r) => r.opportunity.company.name,
        cell: ({ row }) => (
          <Link
            href={`/applications/${row.original.id}`}
            className="flex items-center gap-2.5 outline-none focus-visible:underline"
            onClick={(e) => e.stopPropagation()}
          >
            <CompanyAvatar
              name={row.original.opportunity.company.name}
              logoUrl={row.original.opportunity.company.logoUrl}
            />
            <span className="text-[13px] font-medium text-text">
              {row.original.opportunity.company.name}
            </span>
          </Link>
        ),
      },
      {
        id: 'role',
        header: 'Role',
        accessorFn: (r) => r.opportunity.title,
        cell: ({ getValue }) => (
          <span className="text-[13px] text-text-secondary">{String(getValue())}</span>
        ),
      },
      {
        id: 'channel',
        header: 'Channel',
        accessorFn: (r) => r.channel,
        cell: ({ row }) => <StatusBadge status={CHANNEL_LABELS[row.original.channel]} />,
      },
      {
        id: 'stage',
        header: 'Stage',
        accessorFn: (r) => r.stage,
        cell: ({ row }) => <StatusBadge status={STAGE_LABELS[row.original.stage]} />,
      },
      {
        id: 'lastActivityAt',
        header: 'Last activity',
        accessorFn: (r) => new Date(r.lastActivityAt).getTime(),
        cell: ({ row }) => (
          <span className="tabular text-xs text-text-muted">
            {countdown(new Date(row.original.lastActivityAt))}
          </span>
        ),
      },
    ],
    [],
  );

  // TanStack Table returns functions React Compiler cannot memoise; the table is
  // small and rendered once per list, so skipping memoisation here is correct.
  // eslint-disable-next-line react-hooks/incompatible-library
  const table = useReactTable({
    data: rows,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left">
        <thead>
          {table.getHeaderGroups().map((group) => (
            <tr key={group.id} className="border-b border-border">
              {group.headers.map((header) => {
                const sorted = header.column.getIsSorted();
                return (
                  <th
                    key={header.id}
                    scope="col"
                    aria-sort={
                      sorted === 'asc' ? 'ascending' : sorted === 'desc' ? 'descending' : 'none'
                    }
                    className="px-4 py-2 font-medium"
                  >
                    <button
                      type="button"
                      onClick={header.column.getToggleSortingHandler()}
                      className="eyebrow transition-ui flex items-center gap-1 hover:text-text-secondary"
                    >
                      {flexRender(header.column.columnDef.header, header.getContext())}
                      {sorted === 'asc' ? (
                        <ArrowUp className="size-3" aria-hidden />
                      ) : sorted === 'desc' ? (
                        <ArrowDown className="size-3" aria-hidden />
                      ) : (
                        <ChevronsUpDown className="size-3 opacity-40" aria-hidden />
                      )}
                    </button>
                  </th>
                );
              })}
            </tr>
          ))}
        </thead>
        <tbody>
          {table.getRowModel().rows.map((row) => (
            <tr
              key={row.id}
              onClick={() => router.push(`/applications/${row.original.id}`)}
              className={cn(
                'transition-ui cursor-pointer border-b border-border-subtle last:border-b-0',
                'hover:bg-surface-hover',
              )}
            >
              {row.getVisibleCells().map((cell) => (
                <td key={cell.id} className="px-4 py-2.5">
                  {flexRender(cell.column.columnDef.cell, cell.getContext())}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
