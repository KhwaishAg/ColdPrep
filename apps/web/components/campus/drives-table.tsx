'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ATTENDANCE_LABELS,
  CAMPUS_EVENT_LABELS,
  ELIGIBILITY_VERDICT_LABELS,
  STAGE_LABELS,
  type StatusDescriptor,
} from '@coldprep/shared';
import { formatDate, formatDateOnly } from '@/lib/format';
import { Badge } from '@/components/ui/badge';
import { CompanyAvatar } from '@/components/shared/company-avatar';
import { StatusBadge } from '@/components/shared/status-badge';
import type { DriveListItem } from './types';

const NOT_REGISTERED: StatusDescriptor = {
  label: 'Not registered',
  icon: 'Circle',
  tone: 'neutral',
};

/** What the Status column says: a result if there is one, otherwise registration. */
function statusFor(drive: DriveListItem): StatusDescriptor {
  const stage = drive.application?.stage;
  if (stage === 'OFFER' || stage === 'ACCEPTED' || stage === 'REJECTED' || stage === 'WITHDRAWN') {
    return STAGE_LABELS[stage];
  }
  return drive.isRegistered ? ATTENDANCE_LABELS.REGISTERED : NOT_REGISTERED;
}

/**
 * The Upcoming Drives table (UI §15): Company, Role, Eligibility, Date, Stage,
 * Status and a View action. A semantic table, so it reads correctly with a
 * screen reader; the company is a real link and the whole row opens the drive.
 */
export function DrivesTable({ drives }: { drives: DriveListItem[] }): React.ReactElement {
  const router = useRouter();
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left">
        <thead>
          <tr className="border-b border-border">
            {['Company', 'Role', 'Eligibility', 'Date', 'Stage', 'Status'].map((h) => (
              <th key={h} scope="col" className="eyebrow px-4 py-2 font-medium">
                {h}
              </th>
            ))}
            <th scope="col" className="px-4 py-2">
              <span className="sr-only">Open</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {drives.map((drive) => {
            const verdict = ELIGIBILITY_VERDICT_LABELS[drive.eligibility.verdict];
            const date = drive.nextEvent
              ? formatDate(new Date(drive.nextEvent.startsAt))
              : drive.driveDate
                ? formatDateOnly(drive.driveDate)
                : null;
            return (
              <tr
                key={drive.id}
                onClick={() => router.push(`/on-campus/${drive.id}`)}
                className="transition-ui cursor-pointer border-b border-border-subtle last:border-b-0 hover:bg-surface-hover"
              >
                <td className="px-4 py-2.5">
                  <Link
                    href={`/on-campus/${drive.id}`}
                    onClick={(e) => e.stopPropagation()}
                    className="flex items-center gap-2.5 outline-none focus-visible:underline"
                  >
                    <CompanyAvatar name={drive.company.name} logoUrl={drive.company.logoUrl} />
                    <span className="text-[13px] font-medium text-text">
                      {drive.company.name}
                      {drive.isDemo ? (
                        <Badge appearance="outline" className="ml-2">
                          Demo
                        </Badge>
                      ) : null}
                    </span>
                  </Link>
                </td>
                <td className="px-4 py-2.5 text-[13px] text-text-secondary">{drive.role}</td>
                <td className="px-4 py-2.5">
                  <div className="flex flex-col items-start gap-0.5">
                    <StatusBadge status={verdict} />
                    {drive.eligibility.decidedBy ? (
                      <span className="max-w-48 text-[11px] leading-4 text-text-muted">
                        {drive.eligibility.decidedBy.label}
                      </span>
                    ) : null}
                  </div>
                </td>
                <td className="px-4 py-2.5">
                  {date ? (
                    <div className="flex flex-col">
                      <span className="tabular text-[13px] text-text">{date}</span>
                      {drive.nextEvent ? (
                        <span className="text-[11px] text-text-muted">
                          {CAMPUS_EVENT_LABELS[drive.nextEvent.type].label}
                        </span>
                      ) : null}
                    </div>
                  ) : (
                    <span className="text-xs text-text-muted">Not set</span>
                  )}
                </td>
                <td className="px-4 py-2.5 text-[13px] text-text">{drive.currentStage}</td>
                <td className="px-4 py-2.5">
                  <StatusBadge status={statusFor(drive)} />
                </td>
                <td className="px-4 py-2.5 text-right">
                  <Link
                    href={`/on-campus/${drive.id}`}
                    onClick={(e) => e.stopPropagation()}
                    aria-label={`View ${drive.company.name}, ${drive.role}`}
                    className="transition-ui rounded-control px-2 py-1 text-xs font-medium text-primary hover:bg-accent-surface focus-visible:outline-2 focus-visible:outline-ring"
                  >
                    View
                  </Link>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
