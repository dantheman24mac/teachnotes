import { AuthorizationError, requireApprovedUser } from "@/lib/auth";
import { getInvoice } from "@/lib/data";
import { convertInvoiceWorkbookToPdf } from "@/lib/invoice-artifacts";
import { invoiceArtifactBaseName } from "@/lib/invoice-workbook";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/server";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (isSupabaseConfigured()) {
    try {
      await requireApprovedUser();
    } catch (error) {
      const status = error instanceof AuthorizationError ? error.status : 500;
      return Response.json({ error: status === 401 ? "Unauthorized" : "Forbidden" }, { status });
    }
  }
  const { id } = await params;
  const invoice = await getInvoice(id);
  if (!invoice) return new Response("Not found", { status: 404 });
  const filename = `${invoiceArtifactBaseName(invoice)}.pdf`;
  const headers = {
    "content-type": "application/pdf",
    "content-disposition": `attachment; filename="${filename}"`,
    "cache-control": "private, no-store",
  };
  if (!isSupabaseConfigured()) {
    return new Response("Invoice PDF is not ready", { status: 409, headers: { "cache-control": "private, no-store" } });
  }
  const supabase = await createClient();
  if (invoice.pdfPath) {
    const { data } = await supabase.storage.from("invoices").download(invoice.pdfPath);
    if (data) return new Response(data, { headers });
    return new Response("Invoice PDF is unavailable", { status: 503, headers: { "cache-control": "private, no-store" } });
  }
  if (invoice.xlsxPath) {
    const { data, error } = await supabase.storage.from("invoices").download(invoice.xlsxPath);
    if (error || !data) {
      return new Response("Invoice PDF is unavailable", { status: 503, headers: { "cache-control": "private, no-store" } });
    }
    try {
      const pdf = await convertInvoiceWorkbookToPdf(Buffer.from(await data.arrayBuffer()));
      return new Response(new Uint8Array(pdf), { headers });
    } catch {
      return new Response("Invoice PDF is unavailable", { status: 503, headers: { "cache-control": "private, no-store" } });
    }
  }
  return new Response("Invoice PDF is not ready", { status: 409, headers: { "cache-control": "private, no-store" } });
}
