import type { AuditEntry } from '@gcp-backstage/backstage-plugin-gcp-core-common';
import { EmptyState } from './EmptyState';

/** Read-only view of audit rows (SUITE §5 "Audit"); paging is the caller's (server-side). */
export function AuditLogTable(props: { entries: AuditEntry[]; emptyTitle?: string }) {
  if (props.entries.length === 0) return <EmptyState title={props.emptyTitle ?? 'No audit entries'} />;
  return (
    <table style={{ width: '100%', borderCollapse: 'collapse' }}>
      <thead>
        <tr>
          {['When', 'Actor', 'Action', 'Target', 'Reason', 'Ticket', 'Mode'].map(h => (
            <th key={h} scope="col" style={{ textAlign: 'left', padding: 6 }}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {props.entries.map((e, i) => (
          <tr key={e.id ?? i}>
            <td style={{ padding: 6 }}>{e.occurredAt ? new Date(e.occurredAt).toISOString() : ''}</td>
            <td style={{ padding: 6 }}>{e.actor}</td>
            <td style={{ padding: 6 }}>{e.action}</td>
            <td style={{ padding: 6 }}>{e.target}</td>
            <td style={{ padding: 6 }}>{e.reason ?? ''}</td>
            <td style={{ padding: 6 }}>{e.ticketRef ?? ''}</td>
            <td style={{ padding: 6 }}>{e.dryRun ? 'shadow' : 'applied'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
