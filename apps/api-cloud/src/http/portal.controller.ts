import { randomInt, randomUUID } from "node:crypto";
import {
  type PortalBillingResult,
  type PortalCodeRequested,
  type PortalDataDeleted,
  portalBillingResult,
  portalBuyerFound,
  portalBuyerLookupCommand,
  portalCodeCommand,
  portalCodeRequested,
  portalDataDeleted,
  type RememberedPortalBilling,
  recordPortalBillingCommand,
  rememberedPortalBilling,
  requestPortalCodeCommand,
} from "@blackhole/contracts";
import {
  HmacCodeDigest,
  HmacLinkSigner,
} from "@blackhole/invoicing/adapters/crypto/hmac-link-signer";
import {
  BillingDataStore,
  DATA_DELETION,
  DataDeletionStore,
  LookUpPortalBuyer,
  MunicipalityCatalog,
  OneTimeCodeSender,
  RECORD_BILLING_DATA,
  REMEMBERED_CODE_VERIFICATION,
  RecordBillingData,
  RememberedCodeStore,
  RememberedContactStore,
  RequestDataDeletion,
  RequestRememberedCode,
  VerifyRememberedCode,
} from "@blackhole/invoicing/application/entry-port";
import {
  type EvaluatedPortalLink,
  PORTAL_LINK_PURPOSE,
  revealPortalLink,
} from "@blackhole/invoicing/domain";
import { DiningRoomRepository } from "@blackhole/orders/application/ports/dining-room-repository";
import { RealtimeHub } from "@blackhole/orders/application/ports/realtime-hub";
import { Secrets } from "@blackhole/platform/application/entry-port";
import { OrganizationRepository } from "@blackhole/platform/application/ports/organization-repository";
import {
  Body,
  Controller,
  HttpCode,
  HttpException,
  HttpStatus,
  Inject,
  Post,
} from "@nestjs/common";
import { RealtimeBillingDataNotifier } from "#src/composition/realtime-billing-data-notifier.js";

const refuse = (): never => {
  throw new HttpException({}, HttpStatus.NOT_FOUND);
};

const unprocessable = (body: PortalBillingResult): never => {
  throw new HttpException(body, HttpStatus.UNPROCESSABLE_ENTITY);
};

const nextDigit = (): number => randomInt(0, 10);

export const routePermissions = {
  "POST buyers": "portal.link",
  "POST billing-data": "portal.link",
  "POST remembered-codes": "portal.link",
  "POST remembered-codes/verify": "portal.link",
  "POST billing-data/deletion": "portal.link",
} as const;

/**
 * Public routes behind a signed pre-bill link. No session: the link binds the
 * tenant, venue and check, and every refusal has the same empty shape.
 */
@Controller("portal")
export class PortalController {
  constructor(
    @Inject(LookUpPortalBuyer)
    private readonly buyers: LookUpPortalBuyer,
    @Inject(Secrets)
    private readonly secrets: Secrets,
    @Inject(BillingDataStore)
    private readonly billing: BillingDataStore,
    @Inject(RememberedContactStore)
    private readonly contacts: RememberedContactStore,
    @Inject(RememberedCodeStore)
    private readonly codes: RememberedCodeStore,
    @Inject(DataDeletionStore)
    private readonly deletions: DataDeletionStore,
    @Inject(MunicipalityCatalog)
    private readonly municipalities: MunicipalityCatalog,
    @Inject(OneTimeCodeSender)
    private readonly sender: OneTimeCodeSender,
    @Inject(RealtimeHub)
    private readonly realtime: RealtimeHub,
    @Inject(DiningRoomRepository)
    private readonly diningRooms: DiningRoomRepository,
    @Inject(OrganizationRepository)
    private readonly organizations: OrganizationRepository,
  ) {}

  @Post("buyers")
  @HttpCode(HttpStatus.OK)
  async lookupBuyer(@Body() body: unknown) {
    const parsed = portalBuyerLookupCommand.safeParse(body);

    if (!parsed.success) {
      return refuse();
    }

    const link = await this.openPreBill(parsed.data.token, parsed.data.at);
    const lookup = await this.buyers.execute({
      lookupId: randomUUID(),
      taxId: link.tenantId,
      companyId: link.tenantId,
      documentType: parsed.data.documentType,
      documentNumber: parsed.data.documentNumber,
      at: parsed.data.at,
      link: "visible",
    });

    if (lookup.outcome !== "found") {
      return refuse();
    }

    return portalBuyerFound.parse({
      outcome: lookup.outcome,
      lookupId: lookup.lookupId,
      maskedName: lookup.maskedName,
      maskedEmail: lookup.maskedEmail,
    });
  }

  @Post("billing-data")
  @HttpCode(HttpStatus.OK)
  async recordBilling(@Body() body: unknown): Promise<PortalBillingResult> {
    const parsed = recordPortalBillingCommand.safeParse(body);

    if (!parsed.success) {
      return refuse();
    }

    const command = parsed.data;
    const link = await this.openPreBill(command.token, command.at);
    const result = await new RecordBillingData(
      this.billing,
      this.municipalities,
      new RealtimeBillingDataNotifier(
        this.realtime,
        this.diningRooms,
        link.tenantId,
        link.venueId,
      ),
    ).execute({
      companyId: link.tenantId,
      checkId: link.checkId,
      documentType: command.documentType,
      documentNumber: command.documentNumber,
      personType: command.personType,
      name: command.name,
      email: command.email,
      municipalityCode: command.municipalityCode,
      consent: command.consent,
      remember: command.remember,
      at: command.at,
    });

    if (result.outcome === RECORD_BILLING_DATA.FIELD_ERROR) {
      return unprocessable({ outcome: "field_error", field: result.field });
    }

    if (result.outcome === RECORD_BILLING_DATA.NOT_STORED) {
      return unprocessable({ outcome: "not_stored" });
    }

    return portalBillingResult.parse({ outcome: "stored" });
  }

  /**
   * Always 202 with the same body, whether or not the ID is remembered and
   * whether or not delivery worked, so the route cannot list remembered IDs.
   */
  @Post("remembered-codes")
  @HttpCode(HttpStatus.ACCEPTED)
  async requestCode(@Body() body: unknown): Promise<PortalCodeRequested> {
    const parsed = requestPortalCodeCommand.safeParse(body);

    if (!parsed.success) {
      return refuse();
    }

    const command = parsed.data;
    const link = await this.openPreBill(command.token, command.at);
    const digest = await this.codeDigest();
    const organization = await this.organizations.load(link.tenantId);

    try {
      await new RequestRememberedCode(
        this.contacts,
        this.sender,
        (code) => digest.digest(code),
        nextDigit,
      ).execute({
        companyId: link.tenantId,
        companyName: organization?.name ?? "",
        documentType: command.documentType,
        documentNumber: command.documentNumber,
        at: command.at,
        typedDestination: "",
      });
    } catch {
      // Delivery failures answer like any other request; see the doc above.
    }

    return portalCodeRequested.parse({ outcome: "requested" });
  }

  @Post("remembered-codes/verify")
  @HttpCode(HttpStatus.OK)
  async verifyCode(@Body() body: unknown): Promise<RememberedPortalBilling> {
    const parsed = portalCodeCommand.safeParse(body);

    if (!parsed.success) {
      return refuse();
    }

    const command = parsed.data;
    const link = await this.openPreBill(command.token, command.at);
    const result = await new VerifyRememberedCode(
      this.codes,
      await this.codeDigest(),
    ).execute({
      companyId: link.tenantId,
      documentType: command.documentType,
      documentNumber: command.documentNumber,
      code: command.code,
      at: command.at,
    });

    if (result.outcome !== REMEMBERED_CODE_VERIFICATION.REVEALED) {
      return refuse();
    }

    return rememberedPortalBilling.parse({
      outcome: "revealed",
      billing: result.billing,
    });
  }

  @Post("billing-data/deletion")
  @HttpCode(HttpStatus.OK)
  async deleteBilling(@Body() body: unknown): Promise<PortalDataDeleted> {
    const parsed = portalCodeCommand.safeParse(body);

    if (!parsed.success) {
      return refuse();
    }

    const command = parsed.data;
    const link = await this.openPreBill(command.token, command.at);
    const result = await new RequestDataDeletion(
      this.deletions,
      await this.codeDigest(),
    ).execute({
      companyId: link.tenantId,
      documentType: command.documentType,
      documentNumber: command.documentNumber,
      code: command.code,
      at: command.at,
    });

    if (result.outcome !== DATA_DELETION.DELETED) {
      return refuse();
    }

    return portalDataDeleted.parse({ outcome: "deleted" });
  }

  private async openPreBill(
    token: string,
    at: string,
  ): Promise<EvaluatedPortalLink> {
    const signed = token.startsWith("/d/") ? token : `/d/${token}`;
    const link = await new HmacLinkSigner(this.secrets)
      .verify(signed)
      .catch(() => null);

    if (link === null || link.purpose !== PORTAL_LINK_PURPOSE.PRE_BILL) {
      return refuse();
    }

    const disclosure = revealPortalLink({
      link,
      account: {
        tenantId: link.tenantId,
        venueId: link.venueId,
        checkId: link.checkId,
      },
      at,
    });

    if (disclosure.outcome !== "visible") {
      return refuse();
    }

    return link;
  }

  private codeDigest(): Promise<HmacCodeDigest> {
    return HmacCodeDigest.open(this.secrets).catch(() => refuse());
  }
}
