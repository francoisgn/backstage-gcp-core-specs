import type { GitOpsChangeRequestRef, PipelineStatus } from '@belayline/backstage-plugin-gcp-core-common';
import { planMutations } from './mutations';
import type { GcpGitOpsProvider, GitOpsChangeRequestInput } from './types';

/** Seed files and shadow mode of the simulated GitOps provider. */
export interface SimulatedGitOpsOptions {
  /** Initial files: repository → path → content (default branch). */
  files?: Record<string, Record<string, string>>;
  shadowMode?: boolean;
  baseUrl?: string;
}

/**
 * In-memory GitOps provider: change requests are numbered 1, 2…; their pipeline is `success` and they stay `open`
 * until `merge(ref)` applies them to the default branch. Deterministic, no network.
 */
export function createSimulatedGitOpsProvider(options: SimulatedGitOpsOptions = {}) {
  const baseUrl = options.baseUrl ?? 'https://git.example.com';
  const repos = new Map<string, Map<string, string>>();
  for (const [repo, files] of Object.entries(options.files ?? {})) repos.set(repo, new Map(Object.entries(files)));
  const changes = new Map<string, { state: 'open' | 'merged' | 'closed'; repo: string; files: Array<{ path: string; after: string | null }> }>();
  const branches = new Set<string>();
  let counter = 0;

  const provider: GcpGitOpsProvider & {
    merge(ref: GitOpsChangeRequestRef): void;
    close(ref: GitOpsChangeRequestRef): void;
    requests: GitOpsChangeRequestInput[];
  } = {
    id: 'simulated',
    requests: [],
    async readFile(repository, path) {
      return repos.get(repository)?.get(path);
    },
    async openChangeRequest(input) {
      const files = await planMutations(input.mutations, p => provider.readFile(input.repository, p));
      if (files.length === 0) return { status: 'no_change', files };
      if (options.shadowMode) return { status: 'shadow_skip', files };
      const branchKey = `${input.repository}#${input.branch}`;
      if (branches.has(branchKey)) throw new Error(`Branch ${input.branch} already exists in ${input.repository}`);
      branches.add(branchKey);
      provider.requests.push(input);
      const id = String(++counter);
      changes.set(`${input.repository}#${id}`, { state: 'open', repo: input.repository, files });
      return {
        status: 'opened',
        files,
        changeRequest: {
          repository: input.repository,
          id,
          url: `${baseUrl}/${input.repository}/-/merge_requests/${id}`,
          branch: input.branch,
        },
      };
    },
    async getChangeRequestState(ref) {
      return changes.get(`${ref.repository}#${ref.id}`)?.state ?? 'closed';
    },
    async getPipelineStatus(ref): Promise<PipelineStatus> {
      return changes.has(`${ref.repository}#${ref.id}`) ? { state: 'success', raw: 'success' } : { state: 'unknown' };
    },
    merge(ref) {
      const change = changes.get(`${ref.repository}#${ref.id}`);
      if (!change || change.state !== 'open') throw new Error(`Change request ${ref.id} is not open`);
      const repo = repos.get(change.repo) ?? new Map<string, string>();
      repos.set(change.repo, repo);
      for (const f of change.files) {
        if (f.after === null) repo.delete(f.path);
        else repo.set(f.path, f.after);
      }
      change.state = 'merged';
    },
    close(ref) {
      const change = changes.get(`${ref.repository}#${ref.id}`);
      if (change) change.state = 'closed';
    },
  };
  return provider;
}
