import {
  type BillingDataNotice,
  BillingDataNotifier,
} from "@blackhole/invoicing/application/entry-port";
import type { DiningRoomRepository } from "@blackhole/orders/application/ports/dining-room-repository";
import type { RealtimeHub } from "@blackhole/orders/application/ports/realtime-hub";

/**
 * Tells the register that portal data arrived for one check. The link already
 * fixed the tenant and venue; the table comes from the stored check.
 */
export class RealtimeBillingDataNotifier extends BillingDataNotifier {
  constructor(
    private readonly hub: RealtimeHub,
    private readonly diningRooms: DiningRoomRepository,
    private readonly tenantId: string,
    private readonly venueId: string,
  ) {
    super();
  }

  override async billingDataReceived(notice: BillingDataNotice): Promise<void> {
    const check = await this.diningRooms.loadCheck(
      this.tenantId,
      this.venueId,
      notice.checkId,
    );

    if (!check) {
      return;
    }

    await this.hub.publish({
      kind: "billing_data_received",
      tenantId: this.tenantId,
      venueId: this.venueId,
      checkId: notice.checkId,
      tableId: check.tableId,
    });
  }
}
