"use client";

export default function DashboardError({
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  return (
    <div className="status-page">
      <div className="status-card">
        <p className="eyebrow">Something went wrong</p>
        <h1>This page could not load</h1>
        <p className="subtle">Your data is safe. Try again, and if the problem keeps happening, reload the page.</p>
        <div className="invoice-actions">
          <button type="button" className="button-primary full-width" onClick={() => unstable_retry()}>
            Try again
          </button>
        </div>
      </div>
    </div>
  );
}
