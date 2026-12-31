import { useEffect, useState } from "react";
import { Alert, Button, Card, Col, Drawer, Empty, Input, Row, Select, Skeleton, Space, Statistic, Table, Tag, Typography } from "antd";
import { CheckCircleOutlined, CreditCardOutlined, FileTextOutlined, PlusOutlined, PrinterOutlined, ReloadOutlined, SearchOutlined, WalletOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import utc from "dayjs/plugin/utc";
import timezone from "dayjs/plugin/timezone";
import { useLocation, useNavigate } from "react-router-dom";
import { clinicConfig } from "../../../config/clinic.config";
import { useStaffAccess, type StaffProfile } from "../../../hooks/useStaffAccess";
import { billingApi, paymentLabels, type Invoice, type InvoiceDetail } from "../billing.api";
import { cents, money } from "../billing.money";
import { InvoiceCreator, PaymentRecorder } from "../components/BillingForms";
import InvoiceReceipt from "../components/InvoiceReceipt";
import "./billing.css";

dayjs.extend(utc);
dayjs.extend(timezone);
const zone = clinicConfig.locale.timezone;
const today = () => dayjs().tz(zone);
const statusNames: Record<string, string> = { unpaid: "Unpaid", partially_paid: "Partially paid", paid: "Paid" };
const statusColors: Record<string, string> = { unpaid: "gold", partially_paid: "blue", paid: "green" };
function InvoiceStatus({ invoice }: { invoice: Invoice }) {
  return <Space size={4} wrap><Tag color={invoice.managed ? statusColors[invoice.status] : "default"}>
    {statusNames[invoice.status] || invoice.status || "Unknown"}
  </Tag>{!invoice.managed && <Tag>Historical</Tag>}</Space>;
}

function ClinicBilling({ profile }: { profile: StaffProfile }) {
  const canCreate = profile.permissions.includes("billing.create");
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [fromDate, setFromDate] = useState(() => today().startOf("month").format("YYYY-MM-DD"));
  const [toDate, setToDate] = useState(() => today().format("YYYY-MM-DD"));
  const [revision, setRevision] = useState(0);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<string>();
  const [createOpen, setCreateOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<InvoiceDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detailRevision, setDetailRevision] = useState(0);
  const [paymentInvoice, setPaymentInvoice] = useState<Invoice | null>(null);
  const location = useLocation();
  const navigate = useNavigate();
  const from = dayjs.tz(fromDate, zone).startOf("day").toISOString();
  const to = dayjs.tz(toDate, zone).startOf("day").add(1, "day").toISOString();
  const validRange = Date.parse(to) > Date.parse(from) && Date.parse(to) - Date.parse(from) <= 366 * 86400000;

  useEffect(() => {
    if (location.pathname === "/billing/new" && canCreate) setCreateOpen(true);
  }, [location.pathname, canCreate]);
  useEffect(() => {
    const controller = new AbortController();
    setInvoices([]); setError(null);
    if (!validRange) {
      setLoading(false);
      setError("Choose a valid invoice date range of up to 366 days.");
      return () => controller.abort();
    }
    setLoading(true);
    void billingApi.list(profile.clinic_id, from, to, controller.signal).then((result) => {
      if (!controller.signal.aborted) setInvoices(result.invoices);
    }).catch((err: unknown) => {
      if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "Unable to load invoices.");
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [profile.clinic_id, from, to, validRange, revision]);

  useEffect(() => {
    const controller = new AbortController();
    setDetail(null); setDetailError(null);
    if (!selectedId) { setDetailLoading(false); return () => controller.abort(); }
    setDetailLoading(true);
    void billingApi.detail(profile.clinic_id, selectedId, controller.signal).then((result) => {
      if (!controller.signal.aborted) setDetail(result);
    }).catch((err: unknown) => {
      if (!controller.signal.aborted) setDetailError(err instanceof Error ? err.message : "Unable to load invoice.");
    }).finally(() => { if (!controller.signal.aborted) setDetailLoading(false); });
    return () => controller.abort();
  }, [selectedId, profile.clinic_id, detailRevision]);

  const tracked = invoices.filter((invoice) => invoice.managed);
  const historical = invoices.length - tracked.length;
  const sum = (rows: Invoice[], key: "total_amount" | "paid_amount" | "balance") => rows.reduce((total, invoice) => {
    const amount = invoice[key];
    return amount === null ? total : total + cents(amount);
  }, 0n);
  const stats = [
    { label: "Invoices issued", value: invoices.length.toString(), caption: "In selected period", icon: <FileTextOutlined />, color: "blue" },
    { label: "Invoice value", value: money(sum(invoices, "total_amount")), caption: "In selected period", icon: <WalletOutlined />, color: "purple" },
    { label: "Payments recorded", value: money(sum(tracked, "paid_amount")), caption: "Against tracked invoices", icon: <CheckCircleOutlined />, color: "teal" },
    { label: "Outstanding", value: money(sum(tracked, "balance")), caption: "Tracked invoices only", icon: <CreditCardOutlined />, color: "amber" },
  ];
  const filtered = invoices.filter((invoice) => (!status || (status === "historical" ? !invoice.managed : invoice.managed && invoice.status === status))
    && (!query.trim() || [invoice.invoice_number, invoice.patient_name, invoice.patient_number]
      .some((value) => value?.toLowerCase().includes(query.trim().toLowerCase()))));
  const closeCreator = () => {
    setCreateOpen(false);
    if (location.pathname === "/billing/new") navigate("/billing", { replace: true });
  };
  const canPay = (invoice: Invoice) => profile.permissions.includes("billing.pay") && invoice.managed && invoice.balance !== null && cents(invoice.balance) > 0n;
  const print = () => {
    if (!detail?.invoice.managed) return;
    const previous = document.title;
    document.title = detail.invoice.invoice_number;
    window.print();
    document.title = previous;
  };
  return <div className="dashboard-page billing-page">
    <div className="billing-header"><div><div className="billing-eyebrow">BILLING & PAYMENTS</div>
      <Typography.Title level={2}>A healthier view of your finances.</Typography.Title>
      <Typography.Text type="secondary">Create invoices, record payments and keep every balance in view.</Typography.Text></div>
      <Space wrap><Button icon={<ReloadOutlined />} loading={loading} onClick={() => setRevision((value) => value + 1)}>Refresh</Button>
        {canCreate && <Button type="primary" size="large" icon={<PlusOutlined />} onClick={() => navigate("/billing/new")}>Create invoice</Button>}</Space>
    </div>
    {error && <Alert type="error" showIcon message={error} className="billing-alert" />}
    {success && <Alert type="success" showIcon closable message={success} onClose={() => setSuccess(null)} className="billing-alert" />}
    <Row gutter={[16, 16]} className="billing-stats">{stats.map((item) => <Col xs={24} sm={12} xl={6} key={item.label}>
      <Card><span className={`billing-stat-icon ${item.color}`}>{item.icon}</span>
        <Statistic title={item.label} value={loading || error ? "--" : item.value} />
        <small>{item.caption}</small>
      </Card></Col>)}</Row>
    <Card className="billing-invoices">
      <div className="billing-toolbar">
        <div><Typography.Title level={4}>Invoices</Typography.Title><Typography.Text type="secondary">Every invoice, one clear ledger.</Typography.Text></div>
        <div className="billing-dates">
          <label>From<Input type="date" value={fromDate} onChange={(event) => { if (/^\d{4}-\d{2}-\d{2}$/.test(event.target.value)) setFromDate(event.target.value); }} /></label>
          <label>To<Input type="date" value={toDate} onChange={(event) => { if (/^\d{4}-\d{2}-\d{2}$/.test(event.target.value)) setToDate(event.target.value); }} /></label>
          <Button onClick={() => { setFromDate(today().startOf("month").format("YYYY-MM-DD")); setToDate(today().format("YYYY-MM-DD")); }}>This month</Button>
        </div>
      </div>
      <div className="billing-filters">
        <Input prefix={<SearchOutlined />} value={query} allowClear placeholder="Search invoice number, patient name or patient number" aria-label="Search invoices" onChange={(event) => setQuery(event.target.value)} />
        <Select allowClear value={status} onChange={setStatus} placeholder="All invoices" aria-label="Filter invoices" options={[
          { value: "unpaid", label: "Unpaid (tracked)" }, { value: "partially_paid", label: "Partially paid (tracked)" },
          { value: "paid", label: "Paid (tracked)" }, { value: "historical", label: "Historical invoices" },
        ]} />
        {(query || status) && <Button type="link" onClick={() => { setQuery(""); setStatus(undefined); }}>Clear filters</Button>}
      </div>
      <div className="billing-list-caption"><span>{loading ? "Loading invoices..." : error ? "Invoices unavailable" : `${filtered.length} invoices`} / {zone}</span>
        {historical > 0 && <span>{historical} historical invoice{historical === 1 ? "" : "s"} excluded from paid and outstanding totals.</span>}</div>
      <Table bordered rowKey="id" loading={loading} dataSource={error ? [] : filtered} scroll={{ x: 1000 }} pagination={{ pageSize: 10, showSizeChanger: false }}
        locale={{ emptyText: <Empty description={error ? "Invoices could not be loaded." : query || status ? "No invoices match your filters." : "No invoices in this period."}>
          {canCreate && !error && !query && !status && <Button type="primary" onClick={() => navigate("/billing/new")}>Create your first invoice</Button>}
        </Empty> }} columns={[
          { title: "Invoice", dataIndex: "invoice_number", render: (value: string, invoice: Invoice) => <Button type="link" className="billing-invoice-link" onClick={() => setSelectedId(invoice.id)}>{value}</Button> },
          { title: "Patient", dataIndex: "patient_name", render: (value: string | null, invoice: Invoice) => <div><strong>{value || "Unavailable patient"}</strong><div className="billing-muted">{invoice.patient_number || "No patient number"}</div></div> },
          { title: "Issued", dataIndex: "issued_at", render: (value: string) => dayjs(value).tz(zone).format("DD MMM YYYY") },
          { title: "Total", dataIndex: "total_amount", align: "right", render: (value: string, invoice: Invoice) => money(value, invoice.currency) },
          { title: "Balance", dataIndex: "balance", align: "right", render: (value: string | null, invoice: Invoice) => value === null ? <span className="billing-muted">Unknown</span> : <strong>{money(value, invoice.currency)}</strong> },
          { title: "Status", key: "status", render: (_: unknown, invoice: Invoice) => <InvoiceStatus invoice={invoice} /> },
          { title: "", key: "actions", render: (_: unknown, invoice: Invoice) => <Button onClick={() => setSelectedId(invoice.id)}>View</Button> },
        ]} />
    </Card>
    <Drawer visible={Boolean(selectedId)} width={700} className="billing-detail" title="Invoice details" onClose={() => setSelectedId(null)} destroyOnClose>
      {detailLoading ? <Skeleton active paragraph={{ rows: 10 }} /> : detailError ? <Alert type="error" showIcon message={detailError}
        action={<Button onClick={() => setDetailRevision((value) => value + 1)}>Retry</Button>} /> : detail && <>
        <div className="billing-detail-header"><div><div className="billing-eyebrow">INVOICE</div><Typography.Title level={3}>{detail.invoice.invoice_number}</Typography.Title>
          <Typography.Text type="secondary">{dayjs(detail.invoice.issued_at).tz(zone).format("DD MMM YYYY, h:mm A")}</Typography.Text></div><InvoiceStatus invoice={detail.invoice} /></div>
        <div className="billing-detail-patient"><span>Bill to</span><strong>{detail.invoice.patient_name || "Unavailable patient"}</strong><small>{detail.invoice.patient_number || "No patient number"}</small></div>
        {detail.items !== null && <Table bordered rowKey="id" size="small" pagination={false} dataSource={detail.items} scroll={{ x: 500 }} columns={[
          { title: "Service", dataIndex: "description" }, { title: "Qty", dataIndex: "quantity", align: "right" },
          { title: "Unit price", dataIndex: "unit_price", align: "right", render: (value: string) => money(value, detail.invoice.currency) },
          { title: "Amount", dataIndex: "line_total", align: "right", render: (value: string) => money(value, detail.invoice.currency) },
        ]} />}
        <div className="billing-detail-totals">
          <div><span>Total</span><strong>{money(detail.invoice.total_amount, detail.invoice.currency)}</strong></div>
          <div><span>Paid</span><strong>{detail.invoice.paid_amount === null ? "Unknown" : money(detail.invoice.paid_amount, detail.invoice.currency)}</strong></div>
          <div><span>Outstanding balance</span><strong>{detail.invoice.balance === null ? "Unknown" : money(detail.invoice.balance, detail.invoice.currency)}</strong></div>
        </div>
        {!detail.invoice.managed && <Typography.Paragraph type="secondary">This historical invoice has no verified item or payment ledger in this workflow. Its recorded status is preserved; its balance is not assumed to be zero.</Typography.Paragraph>}
        <Space wrap className="billing-detail-actions">
          {canPay(detail.invoice) && <Button type="primary" icon={<CreditCardOutlined />} onClick={() => setPaymentInvoice(detail.invoice)}>Record payment</Button>}
          {detail.invoice.managed && <Button icon={<PrinterOutlined />} onClick={print}>Print invoice</Button>}
        </Space>
        {detail.payments !== null && <><Typography.Title level={5}>Payment history</Typography.Title>
          {detail.payments.length ? detail.payments.map((payment) => <div key={payment.id} className="billing-payment-row"><div><strong>{paymentLabels[payment.method] || payment.method}</strong>
            <small>{dayjs(payment.received_at).tz(zone).format("DD MMM YYYY, h:mm A")}</small>
            {payment.reference && <small>{payment.reference}</small>}</div><strong>{money(payment.amount, detail.invoice.currency)}</strong></div>)
            : <Typography.Paragraph type="secondary">{cents(detail.invoice.total_amount) === 0n ? "No payment is due for this zero-value invoice." : "No payments recorded yet."}</Typography.Paragraph>}
        </>}
      </>}
    </Drawer>
    {createOpen && canCreate && <InvoiceCreator clinicId={profile.clinic_id} onClose={closeCreator} onSaved={(id) => {
      closeCreator(); setFromDate(today().startOf("month").format("YYYY-MM-DD")); setToDate(today().format("YYYY-MM-DD"));
      setQuery(""); setStatus(undefined); setSelectedId(id); setSuccess("Invoice issued."); setRevision((value) => value + 1);
    }} />}
    {paymentInvoice && profile.permissions.includes("billing.pay") && <PaymentRecorder clinicId={profile.clinic_id} invoice={paymentInvoice} onClose={() => setPaymentInvoice(null)}
      onSaved={() => { setPaymentInvoice(null); setSuccess("Payment recorded."); setDetailRevision((value) => value + 1); setRevision((value) => value + 1); }} />}
    {detail && !detailLoading && !detailError && <InvoiceReceipt detail={detail} />}
  </div>;
}

export default function BillingPage() {
  const { profile, loading, error } = useStaffAccess();
  if (loading) return <div>Loading clinic access...</div>;
  if (!profile) return <Alert type="error" showIcon message={error || "Select a clinic to view billing."} />;
  if (!profile.permissions.includes("billing.view")) return <Alert type="error" showIcon message="You do not have permission to view billing." />;
  return <ClinicBilling key={profile.clinic_id} profile={profile} />;
}
