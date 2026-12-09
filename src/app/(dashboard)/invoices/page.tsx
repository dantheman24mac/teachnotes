import { FileCheck2, Plus, ReceiptText } from "lucide-react";
import Link from "next/link";
import { getBusinessSettings, getInvoices } from "@/lib/data";
import { formatZar } from "@/lib/domain";
import { formatInWorkspaceTime, getWorkspaceDateKey } from "@/lib/timezone";

export const metadata = { title: "Invoices" };

export default async function InvoicesPage() {
  const [invoices, settings] = await Promise.all([getInvoices(), getBusinessSettings()]);
  const currentYear = getWorkspaceDateKey(new Date(), settings.timezone).slice(0, 4);
  const total = invoices
    .filter((invoice) =>
      invoice.status === "finalized"
      && getWorkspaceDateKey(
        invoice.periodStart,
        invoice.tutorSnapshot?.timezone ?? settings.timezone,
      ).startsWith(currentYear),
    )
    .reduce((sum, invoice) => sum + invoice.totalCents, 0);

  return <>
    <div className="page-heading">
      <div>
        <p className="eyebrow">Get paid accurately</p>
        <h1>Invoices</h1>
        <p className="subtle">Finalize immutable monthly records from billable lessons.</p>
      </div>
      <Link href="/invoices/new" className="button-primary"><Plus size={17} /> New invoice</Link>
    </div>
    <section className="metric-grid two">
      <article className="metric-card metric-featured">
        <span>Finalized this year</span>
        <strong>{formatZar(total)}</strong>
        <small>{invoices.filter((invoice) => invoice.status === "finalized").length} invoices</small>
      </article>
      <article className="metric-card">
        <span>Primary workflow</span>
        <strong>All students</strong>
        <small>with per-student support</small>
      </article>
    </section>
    <section className="section-card">
      <div className="section-heading">
        <div><h2>Invoice history</h2><p>Finalized documents never change.</p></div>
        <ReceiptText />
      </div>
      {invoices.length ? <div className="invoice-table-wrap"><table className="invoice-table">
        <thead><tr><th scope="col">Invoice</th><th scope="col">Period</th><th scope="col">Recipient</th><th scope="col">Status</th><th scope="col">Total</th></tr></thead>
        <tbody>
        {invoices.map((invoice) => {
          const timezone = invoice.tutorSnapshot?.timezone ?? settings.timezone;
          return <tr key={invoice.id}>
            <td><Link prefetch={false} href={`/invoices/${invoice.id}`} className="invoice-number-link"><FileCheck2 size={17} /><strong>{invoice.number || "Draft"}</strong></Link></td>
            <td>{formatInWorkspaceTime(invoice.periodStart, timezone, { month: "short", year: "numeric" })}</td>
            <td>{invoice.recipientName}</td>
            <td><em className={`invoice-status ${invoice.status}`}>{invoice.status}</em></td>
            <td><strong>{formatZar(invoice.totalCents)}</strong></td>
          </tr>;
        })}
        </tbody>
      </table></div> : <div className="empty-state"><ReceiptText /><h3>No invoices yet</h3><p>Create your first invoice from completed, billable lessons.</p></div>}
    </section>
  </>;
}
