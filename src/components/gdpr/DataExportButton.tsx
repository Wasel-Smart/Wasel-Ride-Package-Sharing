import { useState } from 'react';
import { WaselButton } from '@/components/wasel-ui/WaselButton';
import { requestDataExport, type DataExportLink } from '@/services/privacyRequests';

export function DataExportButton() {
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<DataExportLink | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleRequest = async () => {
    setPending(true);
    setError(null);
    try {
      const link = await requestDataExport();
      setResult(link);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Export request failed. Please try again.');
    } finally {
      setPending(false);
    }
  };

  if (result) {
    const expiresAt = new Date(result.expiresAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
        <a
          href={result.downloadUrl}
          target="_blank"
          rel="noopener noreferrer"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.5rem',
            padding: '0.5rem 1rem',
            borderRadius: '0.5rem',
            background: 'var(--primary)',
            color: 'var(--primary-foreground)',
            fontWeight: 600,
            fontSize: '0.875rem',
            textDecoration: 'none',
          }}
        >
          Download your data
        </a>
        <p style={{ color: 'var(--muted-foreground)', fontSize: '0.75rem' }}>
          Link expires at {expiresAt}. After it expires, request a new export.
        </p>
        <button
          onClick={() => { setResult(null); }}
          style={{ background: 'none', border: 'none', color: 'var(--muted-foreground)', fontSize: '0.75rem', cursor: 'pointer', textAlign: 'left', padding: 0 }}
        >
          Request another export
        </button>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
      <WaselButton onClick={() => { void handleRequest(); }} disabled={pending} variant="outline">
        {pending ? 'Requesting...' : 'Export My Data'}
      </WaselButton>
      {error && (
        <p style={{ color: 'var(--destructive)', fontSize: '0.75rem' }}>{error}</p>
      )}
    </div>
  );
}