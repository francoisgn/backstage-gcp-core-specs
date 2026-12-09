import { cssVar, gcpSuiteTokens } from '../theme';

/** Tells the user that writes are simulated (shadow mode, SUITE §5); renders nothing when shadow mode is off. */
export function ShadowModeBadge(props: { shadowMode: boolean }) {
  if (!props.shadowMode) return null;
  return (
    <span
      title="Shadow mode: changes are recorded and audited but not applied"
      style={{
        padding: '2px 8px',
        borderRadius: 4,
        border: `1px dashed ${cssVar('accent', gcpSuiteTokens.rag.amber)}`,
        color: cssVar('accent', gcpSuiteTokens.rag.amber),
        fontSize: 12,
        fontWeight: 500,
      }}
    >
      Shadow mode
    </span>
  );
}
