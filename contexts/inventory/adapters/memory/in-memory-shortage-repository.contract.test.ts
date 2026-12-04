import { InMemoryShortageRepository } from "#adapters/memory/in-memory-shortage-repository.js";
import { shortageRepositoryContract } from "#application/ports/shortage-repository.contract.js";

shortageRepositoryContract(() => {
  const repository = new InMemoryShortageRepository();

  return {
    repository,
    inTransaction: (tenantId, work) => repository.inTransaction(tenantId, work),
  };
});
