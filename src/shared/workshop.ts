import { z } from 'zod';

export const projectScope = { projectId: z.string().uuid() };
export const requestScope = { ...projectScope, requestId: z.string().uuid() };
const jobScope = { ...projectScope, jobId: z.string().uuid() };
export const workshopDefinitions = {
  workshop_jobs: {
    schema: z.object({ ...projectScope, jobId: z.string().uuid().optional(), limit: z.number().int().min(1).max(100).default(20) }).strict(),
    description: 'List recent local production jobs, or inspect a single job including result IDs and any interrupted work.'
  },
  workshop_wait: {
    schema: z.object({ ...jobScope, wait: z.number().int().min(0).max(1800).default(50) }).strict(),
    description: 'Wait up to wait seconds for a workshop job. Timeout leaves the job running.'
  },
  workshop_cancel: {
    schema: z.object(jobScope).strict(),
    description: 'Cancel queued or running local production. Retains any completed outputs.'
  }
};

export interface WorkshopJob {
  id: string;
  projectId: string;
  requestId: string;
  operation: string;
  label: string;
  status: 'queued' | 'running' | 'completed' | 'cancelled' | 'interrupted' | 'failed';
  createdAt: string;
  updatedAt: string;
  progress: number;
  assetIds: string[];
  error?: string;
  notes: string[];
  result?: Record<string, unknown>;
}
export const isBusy = (job: WorkshopJob) => job.status === 'running' || job.status === 'queued';
