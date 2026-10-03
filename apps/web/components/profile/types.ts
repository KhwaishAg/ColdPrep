import type { ProficiencyLevel, TargetRoleCategory } from '@coldprep/shared';

/** Shapes the profile API returns. Dates arrive as ISO strings. */
export interface ProfileData {
  id: string;
  college: string | null;
  degree: string | null;
  branch: string | null;
  graduationYear: number | null;
  cgpa: string | null;
  cgpaScale: string;
  activeBacklogs: number;
  totalBacklogs: number;
  targetEmployment: 'INTERNSHIP' | 'FULL_TIME' | 'BOTH';
  headline: string | null;
  summary: string | null;
  githubUrl: string | null;
  linkedinUrl: string | null;
  portfolioUrl: string | null;
  aiEnabled: boolean;
  aiSuggestPlans: boolean;
  onboardingStep: number;
  onboardingCompletedAt: string | null;
}

export interface EducationRow {
  id: string;
  institution: string;
  degree: string | null;
  branch: string | null;
  startDate: string | null;
  endDate: string | null;
  score: string | null;
  isCurrent: boolean;
}

export interface ProjectRow {
  id: string;
  name: string;
  description: string | null;
  stack: string[];
  metrics: string[];
  repoUrl: string | null;
  liveUrl: string | null;
  isHighlighted: boolean;
}

export interface ExperienceRow {
  id: string;
  organization: string;
  role: string;
  location: string | null;
  description: string | null;
  startDate: string | null;
  endDate: string | null;
  isCurrent: boolean;
}

export interface TargetRoleRow {
  id: string;
  title: string;
  category: TargetRoleCategory;
}

export interface SkillRow {
  id: string;
  proficiency: ProficiencyLevel;
  note: string | null;
  isHighlighted: boolean;
  skill: { name: string; category: string };
  evidence: { projectId: string | null; experienceId: string | null }[];
}

export interface HistoryRow {
  id: string;
  entityType: string;
  summary: string;
  source: 'USER' | 'RESUME_IMPORT' | 'SYSTEM';
  createdAt: string;
}
