import { InMemoryPortalStores } from "#adapters/memory/in-memory-portal-stores.js";
import { portalStoresContract } from "#application/ports/portal-stores.contract.js";

portalStoresContract(() => new InMemoryPortalStores());
