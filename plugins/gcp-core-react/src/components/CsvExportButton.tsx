import { useState } from 'react';
import { fetchApiRef, useApi } from '@backstage/core-plugin-api';

/**
 * Downloads a server-side CSV export (all matching rows, SUITE §5 "CSV"). The backend builds the file with
 * `toCsvStream()`; this button only fetches `url` with the user's credentials and saves the response.
 */
export function CsvExportButton(props: { url: string; filename: string; label?: string }) {
  const fetchApi = useApi(fetchApiRef);
  const [state, setState] = useState<'idle' | 'busy' | 'error'>('idle');
  const onClick = async () => {
    setState('busy');
    try {
      const res = await fetchApi.fetch(props.url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      const href = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = href;
      a.download = props.filename;
      a.click();
      URL.revokeObjectURL(href);
      setState('idle');
    } catch {
      setState('error');
    }
  };
  return (
    <span>
      <button type="button" onClick={onClick} disabled={state === 'busy'}>
        {state === 'busy' ? 'Exporting…' : (props.label ?? 'Export CSV')}
      </button>
      {state === 'error' && <span role="alert"> Export failed, try again.</span>}
    </span>
  );
}
