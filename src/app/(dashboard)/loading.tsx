export default function Loading() {
  return (
    <div aria-busy="true" aria-label="Loading page">
      <div className="page-heading" aria-hidden="true">
        <div>
          <div className="skeleton skeleton-eyebrow" />
          <div className="skeleton skeleton-title" />
          <div className="skeleton skeleton-text" />
        </div>
      </div>
      <div aria-hidden="true">
        <div className="section-card skeleton-card">
          <div className="skeleton skeleton-heading" />
          <div className="skeleton skeleton-line" />
          <div className="skeleton skeleton-line" />
          <div className="skeleton skeleton-line short" />
        </div>
        <div className="section-card skeleton-card">
          <div className="skeleton skeleton-heading" />
          <div className="skeleton skeleton-line" />
          <div className="skeleton skeleton-line short" />
        </div>
      </div>
      <span className="sr-only">Loading…</span>
    </div>
  );
}
