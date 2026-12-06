import { cssVar, gcpSuiteTokens, RagStatus } from '../theme';

const LABELS: Record<RagStatus, string> = { red: 'Red', amber: 'Amber', green: 'Green', grey: 'Unknown' };

/** RAG status chip; the text label is always shown (colour is never the only signal). */
export function StatusChip(props: { status: RagStatus; label?: string }) {
  const color = cssVar(`rag-${props.status}`, gcpSuiteTokens.rag[props.status]);
  return (
    <span
      role="status"
      data-status={props.status}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        padding: '2px 10px',
        borderRadius: 999,
        border: `1px solid ${color}`,
        color,
        fontSize: 12,
        fontWeight: 500,
      }}
    >
      <span aria-hidden style={{ width: 8, height: 8, borderRadius: 4, background: color }} />
      {props.label ?? LABELS[props.status]}
    </span>
  );
}
