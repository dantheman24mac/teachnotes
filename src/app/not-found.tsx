import Link from "next/link";

export default function NotFound() {
  return (
    <div className="status-page">
      <div className="status-card">
        <p className="eyebrow">404</p>
        <h1>Page not found</h1>
        <p className="subtle">The page you are looking for does not exist or may have moved.</p>
        <div className="invoice-actions">
          <Link href="/today" className="button-primary full-width">
            Go to Today
          </Link>
        </div>
      </div>
    </div>
  );
}
