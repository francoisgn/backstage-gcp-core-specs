# 0003 — gcp-core is a service, not a plugin: `gcpCoreServiceRef` replaces the spec's extension points

**Status:** Accepted — 2026-12-06 (operator decision D2, SUITE.md §4)

## Context

The spec (`docs/spec/gcp-core-spec.md` §3) describes `gcpProjectAccessResolverExtensionPoint`,
`gcpItsmHookExtensionPoint` and `gcpGitOpsProviderExtensionPoint` on a `gcp-core-backend` plugin, used by the other
plugins. In the New Backend System, "extension points for a given plugin are also only accessible to modules that
extend that same plugin" ([Extension points](https://backstage.io/docs/backend-system/architecture/extension-points)):
the `gcp-spend-protection` plugin cannot call an extension point of the `gcp-core` plugin. Services, by contrast, are
injectable into any plugin or module, and an adopter replaces a service implementation by registering their own
factory ([Services](https://backstage.io/docs/backend-system/architecture/services),
[Service factories](https://backstage.io/docs/backend-system/architecture/services#defining-a-service)).

## Options

1. Extension points on a `gcp-core` plugin: impossible across plugins (above).
2. Each plugin declares its own extension points for resolver, ITSM and GitOps: five copies of the same contract.
3. **A plugin-scoped service `gcpCoreServiceRef` with a `defaultFactory`**, built once per backend in a root context,
   in a backend library (`gcp-core-node`).

## Decision

- `gcpCoreServiceRef` (`createServiceRef<GcpCoreService>`, id `gcp-backstage.gcp-core`, scope `plugin`) with a default
  factory: no registration is needed, and every plugin of the backend receives the same instance (built in
  `createRootContext`), so the project access cache is shared.
- The spec's three extension points become fields of the service: `projects` (`GcpProjectAccessResolver`), `itsm`
  (`GcpItsmHook`), `gitops` (`GcpGitOpsProvider`), plus `directory`, `notifications`, `auth`, `http` and `clients`.
  Their TypeScript contracts are the spec's, unchanged (`listUserProjects`, `checkProjectAccess`, `recordEvent`…).
- Replacement without forking, the spec's "plug in custom internal IAM/CMDB/ITSM resolvers": the adopter registers
  `gcpCoreServiceFactory({ overrides: { projects, itsm, gitops, directory, notifications, clients } })`, or their own
  `createServiceFactory` for `gcpCoreServiceRef`. A replaced resolver is still wrapped by the scope guard and the cache.
- When a variation only concerns one plugin, that plugin offers a module-level extension point of its own (SUITE.md §4).
- The `gcp-core-backend` plugin is optional: it only serves the REST API of the shared project picker.

## Consequences

- The spec's extension-point names do not exist; `HOW_TO_INTEGRATE.md` documents the override instead. This is the
  operator's decision D2, recorded in `docs/DECISIONS.md` (`core.shape`), not a silent deviation.
- One instance per backend process: a resolver override must be safe for concurrent use by several plugins.
