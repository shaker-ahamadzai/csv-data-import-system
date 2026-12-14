import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";

export interface ExistingContact {
  email: string | null;
  phone: string | null;
}

export interface ContactToImport {
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  company: string | null;
}

export interface ContactRepository {
  findExistingContacts(): Promise<ExistingContact[]>;
  createContacts(contacts: ContactToImport[]): Promise<number>;
}

export class PrismaContactRepository implements ContactRepository {
  private readonly prisma: PrismaClient;

  constructor(connectionString: string) {
    const adapter = new PrismaPg({ connectionString });
    this.prisma = new PrismaClient({ adapter });
  }

  async findExistingContacts(): Promise<ExistingContact[]> {
    return this.prisma.contact.findMany({
      where: {
        OR: [{ email: { not: null } }, { phone: { not: null } }],
      },
      select: {
        email: true,
        phone: true,
      },
    });
  }

  async createContacts(contacts: ContactToImport[]): Promise<number> {
    return this.prisma.$transaction(async (transaction) => {
      const result = await transaction.contact.createMany({
        data: contacts,
      });

      return result.count;
    });
  }
}
