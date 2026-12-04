import {
  BillingDataStore,
  type StoredBillingData,
} from "#application/record-billing-data/record-billing-data.js";
import {
  DataDeletionStore,
  type StoredDataDeletion,
} from "#application/request-data-deletion/request-data-deletion.js";
import {
  type RememberedContact,
  RememberedContactStore,
  type StoredOneTimeCode,
} from "#application/request-remembered-code/request-remembered-code.js";
import {
  RememberedCodeStore,
  type StoredRememberedCode,
} from "#application/verify-remembered-code/verify-remembered-code.js";
import type { BillingDataRecord } from "#domain/billing-data.js";
import type { OneTimeCodeRecord } from "#domain/one-time-code.js";

const holderKey = (
  companyId: string,
  documentType: string,
  documentNumber: string,
): string => `${companyId}|${documentType}|${documentNumber}`;

const checkKey = (companyId: string, checkId: string): string =>
  `${companyId}|${checkId}`;

/**
 * One in-memory state behind the four portal stores, with the same rules as
 * the PostgreSQL adapter: consents per holder, a registered contact only on
 * opt-in, and deletion removing that contact.
 */
class PortalState {
  readonly submissions = new Map<string, StoredBillingData>();
  readonly consents = new Map<string, BillingDataRecord>();
  readonly contacts = new Map<string, RememberedContact>();
  readonly codes = new Map<string, OneTimeCodeRecord>();
}

class MemoryBillingDataStore extends BillingDataStore {
  constructor(private readonly state: PortalState) {
    super();
  }

  override async save(row: StoredBillingData): Promise<void> {
    const { companyId, record } = row;
    const holder = holderKey(
      companyId,
      record.documentType,
      record.documentNumber,
    );

    this.state.submissions.set(checkKey(companyId, row.checkId), {
      companyId,
      checkId: row.checkId,
      record,
      remember: row.remember,
    });
    this.state.consents.set(holder, record);

    if (row.remember) {
      this.state.contacts.set(holder, {
        companyId,
        documentType: record.documentType,
        documentNumber: record.documentNumber,
        channel: "email",
        destination: record.email,
        name: record.name,
      });
    }
  }

  override async find(
    companyId: string,
    checkId: string,
  ): Promise<StoredBillingData | null> {
    const stored = this.state.submissions.get(checkKey(companyId, checkId));

    if (!stored) {
      return null;
    }

    return {
      ...stored,
      remember: this.state.contacts.has(
        holderKey(
          companyId,
          stored.record.documentType,
          stored.record.documentNumber,
        ),
      ),
    };
  }
}

class MemoryRememberedContactStore extends RememberedContactStore {
  constructor(private readonly state: PortalState) {
    super();
  }

  override async find(
    companyId: string,
    documentType: string,
    documentNumber: string,
  ): Promise<RememberedContact | null> {
    const contact = this.state.contacts.get(
      holderKey(companyId, documentType, documentNumber),
    );

    return contact ? { ...contact } : null;
  }

  override async save(code: StoredOneTimeCode): Promise<void> {
    this.state.codes.set(
      holderKey(code.companyId, code.documentType, code.documentNumber),
      code.record,
    );
  }
}

class MemoryRememberedCodeStore extends RememberedCodeStore {
  constructor(private readonly state: PortalState) {
    super();
  }

  override async find(
    companyId: string,
    documentType: string,
    documentNumber: string,
  ): Promise<StoredRememberedCode | null> {
    const holder = holderKey(companyId, documentType, documentNumber);
    const person = this.state.consents.get(holder);
    const record = this.state.codes.get(holder);

    if (!person || !record || person.deletedAt !== null) {
      return null;
    }

    return {
      companyId,
      documentType,
      documentNumber,
      billing: {
        documentType: person.documentType,
        documentNumber: person.documentNumber,
        personType: person.personType,
        name: person.name,
        email: person.email,
        municipalityCode: person.municipalityCode,
      },
      record,
    };
  }

  override async save(row: StoredRememberedCode): Promise<void> {
    this.state.codes.set(
      holderKey(row.companyId, row.documentType, row.documentNumber),
      row.record,
    );
  }
}

class MemoryDataDeletionStore extends DataDeletionStore {
  constructor(private readonly state: PortalState) {
    super();
  }

  override async find(
    companyId: string,
    documentType: string,
    documentNumber: string,
  ): Promise<StoredDataDeletion | null> {
    const holder = holderKey(companyId, documentType, documentNumber);
    const billing = this.state.consents.get(holder);
    const record = this.state.codes.get(holder);

    if (!billing || !record) {
      return null;
    }

    return { companyId, documentType, documentNumber, billing, record };
  }

  override async save(row: StoredDataDeletion): Promise<void> {
    const holder = holderKey(
      row.companyId,
      row.documentType,
      row.documentNumber,
    );

    this.state.consents.set(holder, row.billing);
    this.state.codes.set(holder, row.record);

    if (row.billing.deletedAt !== null) {
      this.state.contacts.delete(holder);
    }
  }
}

export class InMemoryPortalStores {
  readonly billing: BillingDataStore;
  readonly contacts: RememberedContactStore;
  readonly codes: RememberedCodeStore;
  readonly deletions: DataDeletionStore;

  constructor() {
    const state = new PortalState();

    this.billing = new MemoryBillingDataStore(state);
    this.contacts = new MemoryRememberedContactStore(state);
    this.codes = new MemoryRememberedCodeStore(state);
    this.deletions = new MemoryDataDeletionStore(state);
  }
}
