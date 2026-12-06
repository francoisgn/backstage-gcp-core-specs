import { useEffect, useId, useState } from 'react';
import { useApi } from '@backstage/core-plugin-api';
import type { ProjectAccessLevel, ScopedGcpProject } from '@gcp-backstage/backstage-plugin-gcp-core-common';
import { gcpCoreApiRef } from '../api';

/**
 * Picks one of the signed-in user's GCP projects at `minLevel` or above (data from the gcp-core backend; the
 * backend re-checks access on every write, this list is a convenience, SUITE §5 "Permissions").
 */
export function ProjectPicker(props: {
  value?: string;
  onChange: (project: ScopedGcpProject | undefined) => void;
  minLevel?: ProjectAccessLevel;
  label?: string;
}) {
  const api = useApi(gcpCoreApiRef);
  const id = useId();
  const [projects, setProjects] = useState<ScopedGcpProject[] | undefined>();
  const [error, setError] = useState<string | undefined>();
  useEffect(() => {
    let live = true;
    api
      .getMyProjects(props.minLevel ?? 'read')
      .then(p => live && setProjects(p))
      .catch(e => live && setError(String(e?.message ?? e)));
    return () => {
      live = false;
    };
  }, [api, props.minLevel]);
  if (error) return <span role="alert">Projects could not be loaded: {error}</span>;
  if (!projects) return <span aria-busy="true">Loading projects…</span>;
  if (projects.length === 0) return <span role="note">No project available at this access level.</span>;
  return (
    <label htmlFor={id} style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}>
      {props.label ?? 'GCP project'}
      <select
        id={id}
        value={props.value ?? ''}
        onChange={e => props.onChange(projects.find(p => p.projectId === e.target.value))}
      >
        <option value="">Select a project</option>
        {projects.map(p => (
          <option key={p.projectId} value={p.projectId}>
            {p.displayName} ({p.projectId}){p.environment ? ` · ${p.environment}` : ''}
          </option>
        ))}
      </select>
    </label>
  );
}
