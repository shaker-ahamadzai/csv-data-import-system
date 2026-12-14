import { describe, expect, it, vi } from "vitest";
import { PrismaContactRepository } from "./contactRepository.js";

describe("PrismaContactRepository", () => {
  it("creates contacts inside a database transaction", async () => {
    const createMany = vi.fn().mockResolvedValue({ count: 2 });
    const transaction = {
      contact: {
        createMany,
      },
    };
    const prisma = {
      $transaction: vi.fn(
        async (
          callback: (client: typeof transaction) => Promise<number>,
        ) => callback(transaction),
      ),
    };
    const repository = Object.create(
      PrismaContactRepository.prototype,
    ) as PrismaContactRepository;
    Object.assign(repository, { prisma });

    const contacts = [
      {
        firstName: "Alice",
        lastName: "Smith",
        email: "alice@example.com",
        phone: null,
        company: null,
      },
      {
        firstName: "Bob",
        lastName: "Jones",
        email: null,
        phone: "15551234567",
        company: "Example",
      },
    ];

    await expect(repository.createContacts(contacts)).resolves.toBe(2);
    expect(prisma.$transaction).toHaveBeenCalledOnce();
    expect(createMany).toHaveBeenCalledWith({ data: contacts });
  });
});
