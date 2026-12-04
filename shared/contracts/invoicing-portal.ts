import { z } from "zod";

export const portalBuyerLookupCommand = z
  .object({
    token: z.string().min(1),
    documentType: z.string().min(1),
    documentNumber: z.string().min(1),
    at: z.string().min(1),
  })
  .strict();

export type PortalBuyerLookupCommand = z.infer<typeof portalBuyerLookupCommand>;

export const portalBuyerFound = z
  .object({
    outcome: z.literal("found"),
    lookupId: z.string().min(1),
    maskedName: z.string().min(1),
    maskedEmail: z.string().min(1),
  })
  .strict();

export type PortalBuyerFound = z.infer<typeof portalBuyerFound>;

export const reinvoiceWindowMode = z.enum(["same_day", "same_month", "off"]);

export type ReinvoiceWindowMode = z.infer<typeof reinvoiceWindowMode>;

export const requestReinvoiceCommand = z
  .object({
    invoiceNumber: z.string().min(1),
    issuedAt: z.string().min(1),
    at: z.string().min(1),
    windowMode: reinvoiceWindowMode.optional(),
  })
  .strict();

export type RequestReinvoiceCommand = z.infer<typeof requestReinvoiceCommand>;

export const reinvoiceRequestResult = z
  .object({
    outcome: z.enum(["recorded", "rejected"]),
  })
  .strict();

export type ReinvoiceRequestResult = z.infer<typeof reinvoiceRequestResult>;

const salesDocumentStatus = z.enum([
  "generated",
  "sending",
  "accepted",
  "rejected",
  "pending_issuance",
  "uncertain",
]);

const genericBuyer = z
  .object({
    documentType: z.literal("13"),
    documentNumber: z.literal("222222222222"),
    name: z.literal("Consumidor final"),
    responsibility: z.literal("R-99-PN"),
    email: z.email(),
  })
  .strict();

const originalSalesDocument = z
  .object({
    closureId: z.string().min(1),
    referenceCode: z.string().min(1),
    status: salesDocumentStatus,
    buyer: genericBuyer,
    number: z.string().min(1).optional(),
    cufe: z.string().min(1).optional(),
    qr: z.string().min(1).optional(),
  })
  .strict();

const creditNoteCommand = z
  .object({
    referenceCode: z.string().min(1),
    tenantId: z.string().min(1),
    actorId: z.string().min(1),
    authorizerId: z.string().min(1).nullable(),
    deviceId: z.string().min(1),
    siteId: z.string().min(1),
    reason: z.string().min(1),
  })
  .strict();

const taxComponent = z
  .object({
    code: z.string().min(1),
    rate: z.string().min(1),
  })
  .strict();

const documentTaxRule = z
  .object({
    id: z.string().min(1),
    version: z.number().int(),
    taxClassification: z.string().min(1),
    taxes: z.array(taxComponent),
    regime: z.enum(["ordinary", "simple"]).optional(),
    vatResponsible: z.boolean().optional(),
    incResponsible: z.boolean().optional(),
    franchise: z.boolean().optional(),
    channel: z.enum(["dine-in", "take-out", "delivery"]).optional(),
    validFrom: z.string().min(1).optional(),
    validTo: z.string().min(1).optional(),
    fixedCop: z.number().int().optional(),
    marker: z.literal("is_excluded").optional(),
  })
  .strict();

const replacementInvoice = z
  .object({
    closureId: z.string().min(1),
    referenceCode: z.string().min(1),
    taxpayerEmail: z.email(),
    documentBalance: z.number().int().nonnegative(),
    rules: z.array(documentTaxRule),
    siteRangeId: z.string().min(1),
    registerRangeId: z.string().min(1).optional(),
  })
  .strict();

export const approveReinvoiceCommand = z
  .object({
    invoiceNumber: z.string().min(1),
    at: z.string().min(1),
    windowMode: reinvoiceWindowMode.optional(),
    original: originalSalesDocument,
    creditNote: creditNoteCommand,
    invoice: replacementInvoice,
  })
  .strict();

export type ApproveReinvoiceCommand = z.infer<typeof approveReinvoiceCommand>;

export const reinvoiceApprovalResult = z
  .object({
    outcome: z.enum(["approved", "rejected", "denied"]),
  })
  .strict();

export type ReinvoiceApprovalResult = z.infer<typeof reinvoiceApprovalResult>;

const portalHolder = {
  token: z.string().min(1),
  documentType: z.string().min(1),
  documentNumber: z.string().min(1),
  at: z.string().min(1),
};

export const portalBillingConsent = z
  .object({
    accepted: z.boolean(),
    policyVersion: z.string().min(1),
    policyLink: z.string().min(1),
  })
  .strict();

export const recordPortalBillingCommand = z
  .object({
    ...portalHolder,
    personType: z.string().min(1),
    name: z.string().min(1),
    email: z.string().min(1),
    municipalityCode: z.string().min(1),
    consent: portalBillingConsent.optional(),
    remember: z.boolean(),
  })
  .strict();

export type RecordPortalBillingCommand = z.infer<
  typeof recordPortalBillingCommand
>;

export const portalBillingResult = z.discriminatedUnion("outcome", [
  z.object({ outcome: z.literal("stored") }).strict(),
  z.object({ outcome: z.literal("not_stored") }).strict(),
  z
    .object({
      outcome: z.literal("field_error"),
      field: z.literal("documentNumber"),
    })
    .strict(),
]);

export type PortalBillingResult = z.infer<typeof portalBillingResult>;

export const requestPortalCodeCommand = z.object(portalHolder).strict();

export type RequestPortalCodeCommand = z.infer<typeof requestPortalCodeCommand>;

export const portalCodeRequested = z
  .object({ outcome: z.literal("requested") })
  .strict();

export type PortalCodeRequested = z.infer<typeof portalCodeRequested>;

export const portalCodeCommand = z
  .object({ ...portalHolder, code: z.string().regex(/^\d{6}$/) })
  .strict();

export type PortalCodeCommand = z.infer<typeof portalCodeCommand>;

export const rememberedPortalBilling = z
  .object({
    outcome: z.literal("revealed"),
    billing: z
      .object({
        documentType: z.string().min(1),
        documentNumber: z.string().min(1),
        personType: z.string().min(1),
        name: z.string().min(1),
        email: z.string().min(1),
        municipalityCode: z.string().min(1),
      })
      .strict(),
  })
  .strict();

export type RememberedPortalBilling = z.infer<typeof rememberedPortalBilling>;

export const portalDataDeleted = z
  .object({ outcome: z.literal("deleted") })
  .strict();

export type PortalDataDeleted = z.infer<typeof portalDataDeleted>;
