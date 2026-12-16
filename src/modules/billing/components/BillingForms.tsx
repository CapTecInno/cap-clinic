import { useCallback, useRef, useState, type MutableRefObject } from "react";
import { Alert, Button, Form, Input, InputNumber, Modal, Select, Typography } from "antd";
import { DeleteOutlined, PlusOutlined } from "@ant-design/icons";
import RemoteSelect from "../../../components/RemoteSelect";
import { billingApi, paymentLabels, type BillingOption, type CreatePayment, type Invoice } from "../billing.api";
import { cents, decimal, money } from "../billing.money";

interface InvoiceValues {
  patient_id: string;
  items: { service_id?: string; quantity?: number }[];
}
function requestKey(ref: MutableRefObject<string | null>) {
  if (ref.current === null) ref.current = crypto.randomUUID();
  return ref.current;
}

export function InvoiceCreator({ clinicId, onClose, onSaved }: { clinicId: string; onClose: () => void; onSaved: (id: string) => void }) {
  const [form] = Form.useForm<InvoiceValues>();
  const [services, setServices] = useState<Record<string, BillingOption>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submission = useRef<string | null>(null);
  const items: InvoiceValues["items"] = Form.useWatch("items", form) || [];
  const loadPatients = useCallback(async (search: string, signal: AbortSignal) => {
    const result = await billingApi.options(clinicId, "patients", search, signal);
    return result.options.map((option) => ({ value: option.id, label: `${option.label}${option.detail ? ` / ${option.detail}` : ""}` }));
  }, [clinicId]);
  const loadServices = useCallback(async (search: string, signal: AbortSignal) => {
    const result = await billingApi.options(clinicId, "services", search, signal);
    if (!signal.aborted) setServices((previous) => ({ ...previous, ...Object.fromEntries(result.options.map((option) => [option.id, option])) }));
    return result.options.map((option) => ({ value: option.id, label: `${option.label} / ${option.price === null ? "Price unavailable" : money(option.price)}` }));
  }, [clinicId]);
  const lineTotal = (item: InvoiceValues["items"][number] | undefined) => {
    const price = item?.service_id ? services[item.service_id]?.price : null;
    const quantity = item?.quantity;
    return price !== null && price !== undefined && typeof quantity === "number" && Number.isInteger(quantity) && quantity > 0
      ? cents(price) * BigInt(quantity) : null;
  };
  const totals = items.map(lineTotal);
  const preview = totals.length ? totals.reduce<bigint | null>((sum, value) => sum === null || value === null ? null : sum + value, 0n) : null;
  const save = async (values: InvoiceValues) => {
    setError(null); setSaving(true);
    try {
      const lines = values.items.map((item) => {
        const price = item.service_id ? services[item.service_id]?.price : null;
        if (!item.service_id || !item.quantity || price === null || price === undefined) throw new Error("Select an available service and quantity for every item.");
        return { service_id: item.service_id, quantity: item.quantity, expected_unit_price: price };
      });
      const result = await billingApi.create(clinicId, { patient_id: values.patient_id, items: lines, request_key: requestKey(submission) });
      onSaved(result.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to create invoice.");
    } finally { setSaving(false); }
  };
  return <Modal title="Create invoice" visible width={800} onCancel={onClose} onOk={() => form.submit()} confirmLoading={saving}
    okText="Issue invoice" closable={!saving} keyboard={!saving} maskClosable={!saving} cancelButtonProps={{ disabled: saving }}>
    {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 20 }} />}
    <Form form={form} layout="vertical" disabled={saving} initialValues={{ items: [{ quantity: 1 }] }}
      onFinish={(values) => void save(values)}>
      <Form.Item name="patient_id" label="Patient" rules={[{ required: true, message: "Select a patient" }]}>
        <RemoteSelect loadOptions={loadPatients} placeholder="Search patient name, number or phone" emptyText="No matching patients. Add a patient in Patients first." />
      </Form.Item>
      <div className="billing-form-heading"><Typography.Title level={5}>Services</Typography.Title><Typography.Text type="secondary">Catalogue prices / LKR</Typography.Text></div>
      <Form.List name="items" rules={[{ validator: (_, values: unknown[]) => values?.length ? Promise.resolve() : Promise.reject(new Error("Add at least one service")) }]}>
        {(fields, { add, remove }, { errors }) => <>
          {fields.map((field) => {
            const amount = lineTotal(items[field.name]);
            return <div key={field.key} className="billing-item-row">
            <Form.Item name={[field.name, "service_id"]} label="Service" rules={[{ required: true, message: "Select a service" }]}>
              <RemoteSelect loadOptions={loadServices} placeholder="Search active services" emptyText="No matching active services. Manage services in Settings." />
            </Form.Item>
            <Form.Item name={[field.name, "quantity"]} label="Quantity" rules={[{ required: true, type: "integer", min: 1, max: 999, message: "Use 1-999" }]}>
              <InputNumber min={1} max={999} precision={0} style={{ width: "100%" }} />
            </Form.Item>
            <div className="billing-line-total"><small>Line total</small><strong>{amount === null ? "--" : money(amount)}</strong></div>
            <Button icon={<DeleteOutlined />} aria-label={`Remove item ${field.name + 1}`} danger disabled={saving || fields.length === 1} onClick={() => remove(field.name)} />
          </div>;
          })}
          <Form.ErrorList errors={errors} />
          <Button icon={<PlusOutlined />} disabled={saving || fields.length >= 50} onClick={() => add({ quantity: 1 })}>Add service</Button>
        </>}
      </Form.List>
      <div className="billing-invoice-total"><div><strong>Invoice total</strong><small>No tax or discounts. Totals are verified by the server.</small></div><strong>{preview === null ? "--" : money(preview)}</strong></div>
      <Typography.Text type="secondary">Issued invoices are immutable. Review the patient, quantities and prices before issuing.</Typography.Text>
    </Form>
  </Modal>;
}

interface PaymentValues { amount: string; method: CreatePayment["method"]; reference?: string }
export function PaymentRecorder({ clinicId, invoice, onClose, onSaved }: { clinicId: string; invoice: Invoice; onClose: () => void; onSaved: () => void }) {
  const [form] = Form.useForm<PaymentValues>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submission = useRef<string | null>(null);
  const save = async (values: PaymentValues) => {
    setSaving(true); setError(null);
    try {
      const payload = { amount: decimal(cents(values.amount.trim())), method: values.method, reference: values.reference?.trim() || "" };
      await billingApi.pay(clinicId, invoice.id, { ...payload, request_key: requestKey(submission) });
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to record payment.");
    } finally { setSaving(false); }
  };
  return <Modal title={`Record payment / ${invoice.invoice_number}`} visible width={500} onCancel={onClose}
    onOk={() => form.submit()} okText="Record payment" confirmLoading={saving} closable={!saving}
    keyboard={!saving} maskClosable={!saving} cancelButtonProps={{ disabled: saving }}>
    {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}
    <div className="billing-payment-balance"><span>Outstanding balance</span><strong>{invoice.balance === null ? "Unknown" : money(invoice.balance, invoice.currency)}</strong></div>
    <Form form={form} layout="vertical" disabled={saving} onFinish={(values) => void save(values)}
      initialValues={{ amount: invoice.balance, method: "cash" }}>
      <Form.Item name="amount" label={`Amount (${invoice.currency})`} rules={[
        { required: true, message: "Enter the amount received" },
        { validator: (_, value: string | undefined) => {
          if (!value || !/^(0|[1-9]\d{0,9})(\.\d{1,2})?$/.test(value.trim())) return Promise.reject(new Error("Enter an amount with up to 2 decimal places"));
          const amount = cents(value.trim());
          return amount > 0n && invoice.balance !== null && amount <= cents(invoice.balance)
            ? Promise.resolve() : Promise.reject(new Error("Enter an amount greater than zero and no more than the balance"));
        } },
      ]}><Input inputMode="decimal" autoComplete="off" /></Form.Item>
      <Form.Item name="method" label="Method" rules={[{ required: true }]}><Select options={Object.entries(paymentLabels).map(([value, label]) => ({ value, label }))} /></Form.Item>
      <Form.Item name="reference" label="Receipt / transaction reference" rules={[{ max: 120 }]}><Input maxLength={120} /></Form.Item>
      <Typography.Text type="secondary">Record money already received. This does not charge a card or initiate a bank transfer. Do not enter card numbers or security codes.</Typography.Text>
    </Form>
  </Modal>;
}
