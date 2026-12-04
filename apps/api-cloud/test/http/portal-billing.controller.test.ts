import {
  portalBillingResult,
  portalCodeRequested,
  portalDataDeleted,
  rememberedPortalBilling,
} from "@blackhole/contracts";
import { HmacLinkSigner } from "@blackhole/invoicing/adapters/crypto/hmac-link-signer";
import { InMemoryPortalStores } from "@blackhole/invoicing/adapters/memory/in-memory-portal-stores";
import {
  type OneTimeCodeMessage,
  OneTimeCodeSender,
} from "@blackhole/invoicing/application/entry-port";
import { InMemoryDiningRoomRepository } from "@blackhole/orders/adapters/memory/in-memory-dining-room-repository";
import { InMemoryRealtimeHub } from "@blackhole/orders/adapters/memory/in-memory-realtime-hub";
import { Check } from "@blackhole/orders/domain";
import {
  FakeClock,
  FastPasswordHasher,
  FastPinHasher,
  FastSecondFactor,
} from "@blackhole/platform/adapters/memory/fast-identity-doubles";
import { FastSignatureVerifier } from "@blackhole/platform/adapters/memory/fast-signature-verifier";
import { InMemoryFileStorage } from "@blackhole/platform/adapters/memory/in-memory-file-storage";
import { InMemoryIdentityRepository } from "@blackhole/platform/adapters/memory/in-memory-identity-repository";
import { InMemoryOrganizationRepository } from "@blackhole/platform/adapters/memory/in-memory-organization-repository";
import { InMemoryRuntimeMetrics } from "@blackhole/platform/adapters/memory/in-memory-runtime-metrics";
import { InMemorySecrets } from "@blackhole/platform/adapters/memory/in-memory-secrets";
import { InMemoryVenueOperationRepository } from "@blackhole/platform/adapters/memory/in-memory-venue-operation-repository";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { afterEach, expect, it } from "vitest";
import { authorizationDependencies } from "#src/composition/authorization-access.js";
import { createApplication } from "#src/composition/create-application.js";
import { routePermissions } from "#src/http/portal.controller.js";

const tenantId = "organization_company_1";
const venueId = "organization_venue_1";
const checkId = "check_front_1";
const tableId = "table_7";
const linkKey = "portal.link-key";
const openedAt = "2026-11-11T15:00:00.000Z";
const later = "2026-11-12T15:00:00.000Z";
const earlier = "2026-11-10T15:00:00.000Z";
const documentType = "13";
const documentNumber = "1234567890";
const email = "ada@example.com";
const bogota = "11001";

class CapturingSender extends OneTimeCodeSender {
  readonly sent: OneTimeCodeMessage[] = [];

  override async send(message: OneTimeCodeMessage): Promise<void> {
    this.sent.push(message);
  }
}

const applications: NestFastifyApplication[] = [];

afterEach(async () => {
  await Promise.all(applications.splice(0).map((app) => app.close()));
});

const openPortal = async () => {
  const secrets = new InMemorySecrets({ [linkKey]: "portal-test-key" });
  const identities = new InMemoryIdentityRepository();
  const clock = new FakeClock(0);
  const sender = new CapturingSender();
  const stores = new InMemoryPortalStores();
  const realtime = new InMemoryRealtimeHub();
  const diningRooms = new InMemoryDiningRoomRepository();

  await diningRooms.saveCheck(
    Check.open({ id: checkId, tenantId, venueId, tableId, openedAt }),
  );

  const application = await createApplication({
    venueOperations: new InMemoryVenueOperationRepository(),
    organizations: new InMemoryOrganizationRepository(),
    identities,
    passwords: new FastPasswordHasher(),
    pins: new FastPinHasher(),
    secondFactor: new FastSecondFactor(),
    clock,
    signatures: new FastSignatureVerifier(),
    ...authorizationDependencies(identities, clock),
    fileStorage: new InMemoryFileStorage(),
    secrets,
    metrics: new InMemoryRuntimeMetrics(),
    oneTimeCodeSender: sender,
    portalStores: stores,
    realtime,
    diningRooms,
  });

  applications.push(application);

  const token = async (expiresAt = later) => {
    const signed = await new HmacLinkSigner(secrets).sign({
      purpose: "pre_bill",
      tenantId,
      venueId,
      checkId,
      expiresAt,
    });

    return signed.token.slice("/f/".length);
  };

  const post = (url: string, payload: object) =>
    application.inject({ method: "POST", url, payload });

  return { application, sender, stores, realtime, token, post };
};

const billingBody = (token: string, overrides: object = {}) => ({
  token,
  documentType,
  documentNumber,
  at: openedAt,
  personType: "natural",
  name: "Ada Lovelace",
  email,
  municipalityCode: bogota,
  consent: {
    accepted: true,
    policyVersion: "2026-01",
    policyLink: "https://example.com/privacy",
  },
  remember: true,
  ...overrides,
});

const holderBody = (token: string, overrides: object = {}) => ({
  token,
  documentType,
  documentNumber,
  at: openedAt,
  ...overrides,
});

it("given the portal routes, when they are declared, then each public mutation names the link as its permission", () => {
  expect(routePermissions).toMatchObject({
    "POST billing-data": "portal.link",
    "POST remembered-codes": "portal.link",
    "POST remembered-codes/verify": "portal.link",
    "POST billing-data/deletion": "portal.link",
  });
});

it("given a NIT with a wrong check digit, when billing data is posted, then the document number is a field error and nothing is stored", async () => {
  const portal = await openPortal();

  const response = await portal.post(
    "/portal/billing-data",
    billingBody(await portal.token(), {
      documentType: "31",
      documentNumber: "890903938-7",
    }),
  );

  expect(response.statusCode).toBe(422);
  expect(portalBillingResult.parse(response.json())).toEqual({
    outcome: "field_error",
    field: "documentNumber",
  });
  expect(await portal.stores.billing.find(tenantId, checkId)).toBeNull();
  expect(portal.realtime.published).toEqual([]);
});

it("given valid data without accepted consent, when it is posted, then nothing is stored and the register hears nothing", async () => {
  const portal = await openPortal();

  const response = await portal.post(
    "/portal/billing-data",
    billingBody(await portal.token(), { consent: undefined }),
  );

  expect(response.statusCode).toBe(422);
  expect(response.json()).toEqual({ outcome: "not_stored" });
  expect(await portal.stores.billing.find(tenantId, checkId)).toBeNull();
  expect(portal.realtime.published).toEqual([]);
});

it("given a valid link and accepted consent, when billing data is posted, then it is stored for that check and the register sees data received", async () => {
  const portal = await openPortal();

  const response = await portal.post(
    "/portal/billing-data",
    billingBody(await portal.token()),
  );

  expect(response.statusCode).toBe(200);
  expect(portalBillingResult.parse(response.json())).toEqual({
    outcome: "stored",
  });
  expect(await portal.stores.billing.find(tenantId, checkId)).toMatchObject({
    remember: true,
    record: { documentNumber, email },
  });
  expect(portal.realtime.published).toEqual([
    {
      kind: "billing_data_received",
      tenantId,
      venueId,
      checkId,
      tableId,
    },
  ]);
});

it("given an expired or forged link, when any portal route is posted, then the refusal is empty and nothing is stored or sent", async () => {
  const portal = await openPortal();
  const expired = await portal.token(earlier);
  const forged = `${(await portal.token()).slice(0, -2)}xx`;

  for (const token of [expired, forged]) {
    const responses = await Promise.all([
      portal.post("/portal/billing-data", billingBody(token)),
      portal.post("/portal/remembered-codes", holderBody(token)),
      portal.post(
        "/portal/remembered-codes/verify",
        holderBody(token, { code: "123456" }),
      ),
      portal.post(
        "/portal/billing-data/deletion",
        holderBody(token, { code: "123456" }),
      ),
    ]);

    for (const response of responses) {
      expect(response.statusCode).toBe(404);
      expect(response.json()).toEqual({});
    }
  }

  expect(await portal.stores.billing.find(tenantId, checkId)).toBeNull();
  expect(portal.sender.sent).toEqual([]);
});

it("given remembered data, when a code is requested with only the ID, then the code goes to the registered email and the answer matches an unknown ID", async () => {
  const portal = await openPortal();
  const token = await portal.token();

  await portal.post("/portal/billing-data", billingBody(token));
  const known = await portal.post(
    "/portal/remembered-codes",
    holderBody(token),
  );
  const unknown = await portal.post(
    "/portal/remembered-codes",
    holderBody(token, { documentNumber: "999999999" }),
  );

  expect(known.statusCode).toBe(202);
  expect(unknown.statusCode).toBe(202);
  expect(portalCodeRequested.parse(known.json())).toEqual(unknown.json());
  expect(portal.sender.sent).toHaveLength(1);
  expect(portal.sender.sent[0]).toMatchObject({
    channel: "email",
    destination: email,
    expiresInMinutes: 10,
  });
  expect(JSON.stringify(known.json())).not.toContain(email);
});

it("given remembered data, when the received code is verified, then the data is offered, and without that code nothing is shown", async () => {
  const portal = await openPortal();
  const token = await portal.token();

  await portal.post("/portal/billing-data", billingBody(token));
  await portal.post("/portal/remembered-codes", holderBody(token));
  const received = portal.sender.sent[0]?.code ?? "";
  const wrong = received === "000000" ? "111111" : "000000";

  const refused = await portal.post(
    "/portal/remembered-codes/verify",
    holderBody(token, { code: wrong }),
  );
  const revealed = await portal.post(
    "/portal/remembered-codes/verify",
    holderBody(token, { code: received }),
  );

  expect(refused.statusCode).toBe(404);
  expect(refused.json()).toEqual({});
  expect(revealed.statusCode).toBe(200);
  expect(rememberedPortalBilling.parse(revealed.json())).toEqual({
    outcome: "revealed",
    billing: {
      documentType,
      documentNumber,
      personType: "natural",
      name: "Ada Lovelace",
      email,
      municipalityCode: bogota,
    },
  });
});

it("given remembered data and a received code, when deletion is posted, then later code requests send nothing", async () => {
  const portal = await openPortal();
  const token = await portal.token();

  await portal.post("/portal/billing-data", billingBody(token));
  await portal.post("/portal/remembered-codes", holderBody(token));
  const received = portal.sender.sent[0]?.code ?? "";

  const deleted = await portal.post(
    "/portal/billing-data/deletion",
    holderBody(token, { code: received }),
  );
  const again = await portal.post(
    "/portal/remembered-codes",
    holderBody(token),
  );

  expect(deleted.statusCode).toBe(200);
  expect(portalDataDeleted.parse(deleted.json())).toEqual({
    outcome: "deleted",
  });
  expect(again.statusCode).toBe(202);
  expect(portal.sender.sent).toHaveLength(1);
});
