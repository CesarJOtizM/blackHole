import {
  InMemoryIngredientClassification,
  InMemoryStockCountRepository,
} from "#adapters/memory/in-memory-stock-count-repository.js";
import { stockCountRepositoryContract } from "#application/ports/stock-count-repository.contract.js";

stockCountRepositoryContract(() => {
  const repository = new InMemoryStockCountRepository();
  const classifications = new InMemoryIngredientClassification();

  return {
    repository,
    classifications,
    knowIngredient: (tenantId, ingredientId) => {
      classifications.know(tenantId, ingredientId);
    },
    session: (tenantId, documentId) =>
      repository.sessionOf(tenantId, documentId),
    stock: (tenantId, locationId, ingredientId) =>
      repository.stockOf(tenantId, locationId, ingredientId),
    seed: (line) => repository.seed(line),
    reject: (tenantId, documentId) => repository.reject(tenantId, documentId),
  };
});
