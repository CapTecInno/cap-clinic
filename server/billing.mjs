import { databaseError } from "./database-error.mjs";

const uuid = { type: "string", format: "uuid" };
const amount = { type: "string", pattern: "^(0|[1-9][0-9]{0,9})(\\.[0-9]{1,2})?$" };
const params = { type: "object", required: ["clinicId"], properties: { clinicId: uuid } };
const invoiceParams = { type: "object", required: ["clinicId", "invoiceId"], properties: { clinicId: uuid, invoiceId: uuid } };

export function registerBillingRoutes(app) {
  app.get("/api/clinics/:clinicId/billing/invoices", {
    schema: { params, querystring: {
      type: "object", required: ["from", "to"], additionalProperties: false,
      properties: { from: { type: "string", format: "date-time" }, to: { type: "string", format: "date-time" } },
    } },
  }, async (request, reply) => {
    const { from, to } = request.query;
    if (Date.parse(to) <= Date.parse(from) || Date.parse(to) - Date.parse(from) > 366 * 86400000) {
      return reply.code(400).send({ message: "Choose an invoice date range of up to 366 days." });
    }
    const invoices = [];
    for (let offset = 0; offset < 10000; offset += 1000) {
      const { data, error } = await request.database.rpc("clinic_billing_list", {
        p_clinic_id: request.params.clinicId, p_from: from, p_to: to,
      }).range(offset, offset + 999);
      if (error) return databaseError(error, reply, request.log, "billing");
      invoices.push(...data);
      if (data.length < 1000) return { invoices };
    }
    return reply.code(422).send({ message: "Too many invoices. Choose a shorter date range." });
  });

  app.get("/api/clinics/:clinicId/billing/options", {
    schema: { params, querystring: {
      type: "object", required: ["kind"], additionalProperties: false,
      properties: { kind: { enum: ["patients", "services"] }, search: { type: "string", maxLength: 100, default: "" } },
    } },
  }, async (request, reply) => {
    const { data, error } = await request.database.rpc("clinic_billing_options", {
      p_clinic_id: request.params.clinicId, p_kind: request.query.kind, p_search: request.query.search,
    });
    if (error) return databaseError(error, reply, request.log, "billing");
    return { options: data };
  });

  app.get("/api/clinics/:clinicId/billing/invoices/:invoiceId", { schema: { params: invoiceParams } }, async (request, reply) => {
    const { data, error } = await request.database.rpc("clinic_billing_detail", {
      p_clinic_id: request.params.clinicId, p_invoice_id: request.params.invoiceId,
    });
    if (error) return databaseError(error, reply, request.log, "billing");
    return data;
  });

  app.post("/api/clinics/:clinicId/billing/invoices", {
    schema: { params, body: {
      type: "object", additionalProperties: false, required: ["request_key", "patient_id", "items"],
      properties: {
        request_key: uuid, patient_id: uuid,
        items: { type: "array", minItems: 1, maxItems: 50, items: {
          type: "object", additionalProperties: false, required: ["service_id", "quantity", "expected_unit_price"],
          properties: { service_id: uuid, quantity: { type: "integer", minimum: 1, maximum: 999 }, expected_unit_price: amount },
        } },
      },
    } },
  }, async (request, reply) => {
    const { data, error } = await request.database.rpc("clinic_billing_create", {
      p_clinic_id: request.params.clinicId, p_request_key: request.body.request_key,
      p_patient_id: request.body.patient_id, p_items: request.body.items,
    });
    if (error) return databaseError(error, reply, request.log, "billing");
    return reply.code(201).send({ id: data });
  });

  app.post("/api/clinics/:clinicId/billing/invoices/:invoiceId/payments", {
    schema: { params: invoiceParams, body: {
      type: "object", additionalProperties: false, required: ["request_key", "amount", "method"],
      properties: {
        request_key: uuid, amount, method: { enum: ["cash", "card", "bank_transfer"] },
        reference: { type: "string", maxLength: 120, default: "" },
      },
    } },
  }, async (request, reply) => {
    const { data, error } = await request.database.rpc("clinic_billing_payment", {
      p_clinic_id: request.params.clinicId, p_invoice_id: request.params.invoiceId,
      p_request_key: request.body.request_key, p_amount: request.body.amount,
      p_method: request.body.method, p_reference: request.body.reference,
    });
    if (error) return databaseError(error, reply, request.log, "billing");
    return reply.code(201).send({ id: data });
  });
}
