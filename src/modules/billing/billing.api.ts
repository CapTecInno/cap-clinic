import { clinicApi } from "../../services/clinicApi";

export interface Invoice {
  id: string;
  patient_id: string;
  invoice_number: string;
  patient_name: string | null;
  patient_number: string | null;
  issued_at: string;
  currency: string;
  total_amount: string;
  paid_amount: string | null;
  balance: string | null;
  status: string;
  managed: boolean;
}
export interface BillingOption { id: string; label: string; detail: string | null; price: string | null }
export interface InvoiceItem { id: string; description: string; quantity: number; unit_price: string; line_total: string }
export interface Payment { id: string; amount: string; method: string; reference: string | null; received_at: string }
export interface InvoiceDetail {
  invoice: Invoice;
  clinic: { name: string; email: string | null; phone: string | null; address: string | null };
  items: InvoiceItem[] | null;
  payments: Payment[] | null;
}
export interface CreateInvoice {
  request_key: string;
  patient_id: string;
  items: { service_id: string; quantity: number; expected_unit_price: string }[];
}
export interface CreatePayment {
  request_key: string;
  amount: string;
  method: "cash" | "card" | "bank_transfer";
  reference: string;
}
export const paymentLabels: Record<string, string> = { cash: "Cash", card: "Card (record only)", bank_transfer: "Bank transfer (record only)" };
const base = (id: string) => `/clinics/${id}/billing`;
export const billingApi = {
  list: (id: string, from: string, to: string, signal?: AbortSignal) =>
    clinicApi<{ invoices: Invoice[] }>(`${base(id)}/invoices?${new URLSearchParams({ from, to })}`, signal),
  options: (id: string, kind: "patients" | "services", search: string, signal?: AbortSignal) =>
    clinicApi<{ options: BillingOption[] }>(`${base(id)}/options?${new URLSearchParams({ kind, search })}`, signal),
  detail: (id: string, invoiceId: string, signal?: AbortSignal) => clinicApi<InvoiceDetail>(`${base(id)}/invoices/${invoiceId}`, signal),
  create: (id: string, body: CreateInvoice) => clinicApi<{ id: string }>(`${base(id)}/invoices`, undefined, body),
  pay: (id: string, invoiceId: string, body: CreatePayment) => clinicApi<{ id: string }>(`${base(id)}/invoices/${invoiceId}/payments`, undefined, body),
};
