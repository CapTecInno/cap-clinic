import { createPortal } from "react-dom";
import dayjs from "dayjs";
import { clinicConfig } from "../../../config/clinic.config";
import { paymentLabels, type InvoiceDetail } from "../billing.api";
import { money } from "../billing.money";
import ClinicLogo from "../../../components/ClinicLogo";

export default function InvoiceReceipt({ detail }: { detail: InvoiceDetail }) {
  const { invoice, clinic } = detail;
  if (!invoice.managed || !detail.items) return null;
  return createPortal(<section className="billing-print-sheet" aria-hidden="true">
    <header><div className="billing-print-brand"><ClinicLogo className="billing-print-logo" /><div><h1>{clinicConfig.clinicName}</h1>{clinic.address && <p>{clinic.address}</p>}
      <p>{[clinic.phone, clinic.email].filter(Boolean).join(" / ")}</p></div></div><div><h2>INVOICE</h2>
      <strong>{invoice.invoice_number}</strong><p>{dayjs(invoice.issued_at).tz(clinicConfig.locale.timezone).format("DD MMM YYYY, h:mm A")}</p></div></header>
    <div className="billing-print-patient"><small>BILL TO</small><h3>{invoice.patient_name}</h3><p>{invoice.patient_number}</p></div>
    <table><thead><tr><th>Service</th><th>Qty</th><th>Unit price</th><th>Amount</th></tr></thead>
      <tbody>{detail.items.map((item) => <tr key={item.id}><td>{item.description}</td><td>{item.quantity}</td><td>{money(item.unit_price, invoice.currency)}</td><td>{money(item.line_total, invoice.currency)}</td></tr>)}</tbody></table>
    <div className="billing-print-totals"><p>Total <strong>{money(invoice.total_amount, invoice.currency)}</strong></p>
      <p>Paid <strong>{invoice.paid_amount === null ? "Unknown" : money(invoice.paid_amount, invoice.currency)}</strong></p>
      <p>Balance <strong>{invoice.balance === null ? "Unknown" : money(invoice.balance, invoice.currency)}</strong></p></div>
    {Boolean(detail.payments?.length) && <><h3>Payments received</h3><table><thead><tr><th>Date</th><th>Method / reference</th><th>Amount</th></tr></thead>
      <tbody>{detail.payments?.map((payment) => <tr key={payment.id}><td>{dayjs(payment.received_at).tz(clinicConfig.locale.timezone).format("DD MMM YYYY, h:mm A")}</td>
        <td>{paymentLabels[payment.method] || payment.method}{payment.reference ? ` / ${payment.reference}` : ""}</td><td>{money(payment.amount, invoice.currency)}</td></tr>)}</tbody></table></>}
    <footer>Thank you for choosing {clinicConfig.clinicName}. All times are shown in {clinicConfig.locale.timezone}.</footer>
  </section>, document.body);
}
