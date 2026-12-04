## Verification Report

**Change**: p1-08-invoicing-portal
**Version**: N/A
**Mode**: Standard
**strict_tdd**: false
**Commit**: `838dc8f5347e5ea6e1040631c1cf1125eea25e6c` on branch `ccr-db58319d-yzejym`
**Verdict**: **FAIL**. Not ready to archive.

The roadmap listed 1.8 as "Cerrada", but the change was never verified or archived. This run found the use cases tested in isolation but not reachable from the cloud app or the portal screen. This session closed most of that gap (section 7 of `tasks.md`). Two CRITICAL items remain.

Deferred by design (D-37), excluded from the fail set: "Receipt printed during an outage" and "Hybrid outage waits in the cloud".

### Completeness

| Metric | Value |
|--------|-------|
| Tasks total | 38 (1.1–6.6, 7.1–7.6) |
| Tasks complete | 36 |
| Tasks incomplete | 2 (7.7, 7.8) |

### Build & Tests Execution

**Build**: ✅ `pnpm typecheck` exit 0. ✅ `pnpm lint` exit 0. ✅ `pnpm architecture`: no dependency violations.

**Tests**: ✅ 2571 passed / ❌ 0 failed / ⚠️ 0 skipped (`pnpm test`, 413 files)

```text
pnpm exec vitest run --project invoicing --project api-cloud --project orders --project customer-portal --project venue-app --project admin-web
Test Files  198 passed (198)
     Tests  986 passed (986)

pnpm exec vitest run --project api-cloud portal-billing portal.controller reinvoice.controller orders-realtime
Test Files  4 passed (4)
     Tests  20 passed (20)
```

Before this session, `venue-app` and `customer-portal` were not root vitest projects, and CI ran only 6 of the 16 projects. Both are fixed (`41dbdf7`). Earlier "6.x passed" claims had no CI evidence.

### Spec Compliance Matrix

A scenario is compliant only when a test that covers it passed in this run.

| Requirement | Scenario | Evidence | Result |
|-------------|----------|----------|--------|
| Account-Bound Portal Links | Receipt printed during an outage | D-37 | DEFERRED |
| Account-Bound Portal Links | Expired link | `portal-billing.controller.test.ts` "expired or forged link … refusal is empty"; `get-portal-invoice.test.ts` "pre-bill whose invoice was already issued" | ✅ COMPLIANT |
| Account-Bound Portal Links | (requirement) receipt/invoice link shows "in process", then PDF | `GetPortalInvoice` is tested but **no cloud route serves `/f/`**, and `InvoiceLinkScreen` is always rendered `in_process` | ❌ CRITICAL |
| Masked Acquirer Autocomplete | Known ID | `portal.controller.test.ts` "only masks are returned"; `cloud-screens.test.tsx` lookup on blur shows masks | ✅ COMPLIANT |
| Masked Acquirer Autocomplete | Lookup unavailable or abused | Provider failure: `portal.controller.test.ts` shapeless refusal. **Per link and IP limit: the cloud composition uses `AllowingPortalLookupLimiter`**; `DrizzlePortalRequestLimiter` is not wired | ❌ CRITICAL |
| Validated Data With Consent | Invalid NIT | `portal-billing.controller.test.ts` 422 `field_error`; `portal-screens.test.tsx` marks the field | ✅ COMPLIANT |
| Validated Data With Consent | Consent missing | `portal-billing.controller.test.ts` 422 `not_stored`, nothing stored; screen sends nothing without consent | ✅ COMPLIANT |
| Validated Data With Consent | (requirement) deletion stops future use, keeps invoices | `portal-stores.contract.ts` deleted holder (PGlite + memory); `portal-billing.controller.test.ts` later code requests send nothing | ✅ COMPLIANT |
| Remembered Data With One-Time Code | Returning customer | `portal-billing.controller.test.ts` verify reveals; `portal-screens.test.tsx` fills fields | ✅ COMPLIANT |
| Remembered Data With One-Time Code | Only the ID is known | `portal-billing.controller.test.ts` wrong code is 404; known and unknown IDs get the same 202 | ✅ COMPLIANT |
| Delivery to the Cash Register | Online site | `portal-billing.controller.test.ts` publishes `billing_data_received` with the table; `orders-realtime.controller.test.ts` carries it; `register-screen.test.tsx` shows "Datos recibidos" | ✅ COMPLIANT |
| Delivery to the Cash Register | Data after consumer-final issuance | `request-reinvoice.test.ts`, `reinvoice.controller.test.ts` | ✅ COMPLIANT |
| Delivery to the Cash Register | Hybrid outage waits in the cloud | D-37 | DEFERRED |
| Re-invoicing | Approved within window | `approve-reinvoice.test.ts` two documents; `reinvoice.controller.test.ts` approval runs once | ✅ COMPLIANT |
| Re-invoicing | Outside window | `request-reinvoice.test.ts`, `reinvoice.controller.test.ts` no Factus call | ✅ COMPLIANT |

### Issues

**CRITICAL**

1. `/f/<referenceCode>.<hmac>` is not served. `GetPortalInvoice` needs the sales document by `referenceCode`, and `SalesDocumentRepository` only offers `findByClosureId`. The screen hardcodes `in_process`. Task 7.7.
2. Lookups are not rate-limited per link and IP in the cloud app. Task 7.8.

**WARNING**

1. `RequestRememberedCode` issues a new code on every call. The domain `resendOneTimeCode` (60 s) is not used, so a holder's inbox can be flooded. The route answers 202 either way, so this does not leak data.
2. `api-cloud` keeps portal state in memory (`InMemoryPortalStores`), like the rest of invoicing there. The PostgreSQL stores exist and pass the same contract; wiring an invoicing database in `api-cloud` is cross-cutting work, not portal work.
3. `PRIVACY_POLICY` (`2026-01`, `/politica-de-datos`) is a placeholder until each company publishes its policy.
4. The register screen has the "choose before charging" control, but it does not yet load the portal data to compare.

**Fixed in this session**

- Remember opt-in: nothing wrote `remembered_buyers`, so remembered data could never be used (`2e6fa0f`).
- Ley 1581: after deletion, a new code could still be requested and reveal the deleted data. Deletion now removes the contact; `0017_portal_data_deletion.sql` grants it (`2e6fa0f`).
- Production sent one-time codes to a no-op stub; it now uses Twilio/SendGrid (`14946ea`).
- Four portal routes for billing data, codes and deletion (`14946ea`).
- The `/d/` screen claimed "Datos enviados" without any server answer (`838dc8f`).

### Verdict

FAIL: 2 CRITICAL. Do not archive until 7.7 and 7.8 pass.
