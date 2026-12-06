/** GitOps contracts: see `./types`. */
export type { FileMutation, GcpGitOpsProvider, GitOpsChangeRequestInput } from './types';
export {
  deleteFileMutation,
  jsonFileMutation,
  planMutations,
  replaceFileMutation,
  stableJson,
  tfvarsSetMutation,
} from './mutations';
export { createSimulatedGitOpsProvider, type SimulatedGitOpsOptions } from './simulated';
