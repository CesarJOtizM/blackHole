export interface CloudMenuProduct {
  id: string;
  name: string;
  price: number;
  orderable: boolean;
}

const readRecord = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : null;

export const readTableMenu = (body: unknown): CloudMenuProduct[] | null => {
  const record = readRecord(body);
  const products = record?.products;

  if (!Array.isArray(products)) {
    return null;
  }

  const menu = products.flatMap((item) => {
    const product = readRecord(item);

    if (
      product === null ||
      typeof product.id !== "string" ||
      typeof product.name !== "string" ||
      typeof product.price !== "number" ||
      typeof product.orderable !== "boolean"
    ) {
      return [];
    }

    return [
      {
        id: product.id,
        name: product.name,
        price: product.price,
        orderable: product.orderable,
      },
    ];
  });

  return menu.length === 0 ? null : menu;
};

export const readOrderStatus = (
  body: unknown,
): "pending_acceptance" | "applied" | "rejected" | "none" | null => {
  const record = readRecord(body);

  if (
    record === null ||
    (record.status !== "none" &&
      record.status !== "pending_acceptance" &&
      record.status !== "applied" &&
      record.status !== "rejected")
  ) {
    return null;
  }

  return record.status;
};

export interface BuyerMasks {
  name: string;
  email: string;
}

export const readBuyerMasks = (body: unknown): BuyerMasks | null => {
  const record = readRecord(body);

  if (
    record === null ||
    record.outcome !== "found" ||
    typeof record.maskedName !== "string" ||
    typeof record.maskedEmail !== "string"
  ) {
    return null;
  }

  return { name: record.maskedName, email: record.maskedEmail };
};

export interface PortalBilling {
  documentType: string;
  documentNumber: string;
  personType: string;
  name: string;
  email: string;
  municipalityCode: string;
}

const billingFields = [
  "documentType",
  "documentNumber",
  "personType",
  "name",
  "email",
  "municipalityCode",
] as const;

export const readRememberedBilling = (body: unknown): PortalBilling | null => {
  const record = readRecord(body);
  const billing = readRecord(record?.billing);

  if (
    record?.outcome !== "revealed" ||
    billing === null ||
    billingFields.some((field) => typeof billing[field] !== "string")
  ) {
    return null;
  }

  return {
    documentType: String(billing.documentType),
    documentNumber: String(billing.documentNumber),
    personType: String(billing.personType),
    name: String(billing.name),
    email: String(billing.email),
    municipalityCode: String(billing.municipalityCode),
  };
};

export type BillingOutcome = "stored" | "field_error" | "not_stored";

export const readBillingOutcome = (body: unknown): BillingOutcome | null => {
  const outcome = readRecord(body)?.outcome;

  return outcome === "stored" ||
    outcome === "field_error" ||
    outcome === "not_stored"
    ? outcome
    : null;
};
