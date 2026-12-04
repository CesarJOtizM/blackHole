import { expect, it } from "vitest";
import type { BillingDataStore } from "#application/record-billing-data/record-billing-data.js";
import type {
  DataDeletionStore,
  StoredDataDeletion,
} from "#application/request-data-deletion/request-data-deletion.js";
import type { RememberedContactStore } from "#application/request-remembered-code/request-remembered-code.js";
import type { RememberedCodeStore } from "#application/verify-remembered-code/verify-remembered-code.js";
import type { BillingDataRecord } from "#domain/billing-data.js";
import type { OneTimeCodeRecord } from "#domain/one-time-code.js";

export interface PortalStores {
  billing: BillingDataStore;
  contacts: RememberedContactStore;
  codes: RememberedCodeStore;
  deletions: DataDeletionStore;
}

const TENANT_A = "tenant-a";
const TENANT_B = "tenant-b";
const DOCUMENT_TYPE = "13";
const DOCUMENT_NUMBER = "1234567890";
const DELETED_AT = "2026-11-13T15:05:00.000Z";

const billing: BillingDataRecord = {
  documentType: DOCUMENT_TYPE,
  documentNumber: DOCUMENT_NUMBER,
  personType: "natural",
  name: "Ada Lovelace",
  email: "ada@example.com",
  municipalityCode: "11001",
  consent: {
    acceptedAt: "2026-11-13T15:00:00.000Z",
    policyVersion: "2026-01",
    policyLink: "https://example.com/privacy",
  },
  deletedAt: null,
  invoiceSnapshots: [],
};

const code: OneTimeCodeRecord = {
  digest: "digest-not-the-code",
  sentAt: "2026-11-13T15:00:00.000Z",
  expiresAt: "2026-11-13T15:10:00.000Z",
  attemptsRemaining: 5,
  spent: false,
};

export function portalStoresContract(
  open: () => PortalStores | Promise<PortalStores>,
): void {
  it("given billing data with the remember opt-in, when it is saved, then the email becomes the registered contact for that company only", async () => {
    const stores = await open();
    const row = {
      companyId: TENANT_A,
      checkId: "check-2",
      record: billing,
      remember: true,
    };

    await stores.billing.save(row);

    expect(await stores.billing.find(TENANT_A, "check-2")).toEqual(row);
    expect(
      await stores.contacts.find(TENANT_A, DOCUMENT_TYPE, DOCUMENT_NUMBER),
    ).toEqual({
      companyId: TENANT_A,
      documentType: DOCUMENT_TYPE,
      documentNumber: DOCUMENT_NUMBER,
      channel: "email",
      destination: billing.email,
      name: billing.name,
    });
    expect(
      await stores.contacts.find(TENANT_B, DOCUMENT_TYPE, DOCUMENT_NUMBER),
    ).toBeNull();
    expect(await stores.billing.find(TENANT_B, "check-2")).toBeNull();
  });

  it("given billing data without the remember opt-in, when it is saved, then no contact is registered", async () => {
    const stores = await open();

    await stores.billing.save({
      companyId: TENANT_A,
      checkId: "check-3",
      record: billing,
      remember: false,
    });

    expect(
      await stores.contacts.find(TENANT_A, DOCUMENT_TYPE, DOCUMENT_NUMBER),
    ).toBeNull();
  });

  it("given a remembered holder and a sent code, when the code is read back, then the stored identity and that code are offered to the same company only", async () => {
    const stores = await open();

    await stores.billing.save({
      companyId: TENANT_A,
      checkId: "check-5",
      record: billing,
      remember: true,
    });
    await stores.contacts.save({
      companyId: TENANT_A,
      documentType: DOCUMENT_TYPE,
      documentNumber: DOCUMENT_NUMBER,
      record: code,
    });

    expect(
      await stores.codes.find(TENANT_A, DOCUMENT_TYPE, DOCUMENT_NUMBER),
    ).toEqual({
      companyId: TENANT_A,
      documentType: DOCUMENT_TYPE,
      documentNumber: DOCUMENT_NUMBER,
      billing: {
        documentType: DOCUMENT_TYPE,
        documentNumber: DOCUMENT_NUMBER,
        personType: billing.personType,
        name: billing.name,
        email: billing.email,
        municipalityCode: billing.municipalityCode,
      },
      record: code,
    });
    expect(
      await stores.codes.find(TENANT_B, DOCUMENT_TYPE, DOCUMENT_NUMBER),
    ).toBeNull();
  });

  it("given remembered data that was deleted, when the holder asks again, then no contact is offered and no remembered data is read", async () => {
    const stores = await open();

    await stores.billing.save({
      companyId: TENANT_A,
      checkId: "check-4",
      record: billing,
      remember: true,
    });
    await stores.contacts.save({
      companyId: TENANT_A,
      documentType: DOCUMENT_TYPE,
      documentNumber: DOCUMENT_NUMBER,
      record: code,
    });
    const before = await stores.deletions.find(
      TENANT_A,
      DOCUMENT_TYPE,
      DOCUMENT_NUMBER,
    );

    expect(before).not.toBeNull();

    await stores.deletions.save({
      ...(before as StoredDataDeletion),
      billing: { ...billing, deletedAt: DELETED_AT },
      record: { ...code, spent: true },
    });

    expect(
      await stores.contacts.find(TENANT_A, DOCUMENT_TYPE, DOCUMENT_NUMBER),
    ).toBeNull();
    expect(
      await stores.codes.find(TENANT_A, DOCUMENT_TYPE, DOCUMENT_NUMBER),
    ).toBeNull();
    expect(
      (await stores.deletions.find(TENANT_A, DOCUMENT_TYPE, DOCUMENT_NUMBER))
        ?.billing.deletedAt,
    ).toBe(DELETED_AT);
  });
}
