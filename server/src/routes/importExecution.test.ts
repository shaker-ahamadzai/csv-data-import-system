import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../app.js";
import type { ContactRepository } from "../services/contactRepository.js";

const mapping = {
  firstName: "FirstName",
  lastName: "LastName",
  email: "Email",
  phone: "Phone",
  company: "Company",
};

const headers = ["FirstName", "LastName", "Email", "Phone", "Company"];

function createRepository(
  existingContacts: Array<{ email: string | null; phone: string | null }> = [],
) {
  return {
    findExistingContacts: vi.fn().mockResolvedValue(existingContacts),
    createContacts: vi.fn().mockResolvedValue(0),
  } satisfies ContactRepository;
}

describe("POST /api/imports/import", () => {
  it("imports only backend-valid rows", async () => {
    const repository = createRepository();
    repository.createContacts.mockResolvedValue(1);

    const response = await request(createApp(repository))
      .post("/api/imports/import")
      .send({
        rows: [
          {
            FirstName: " Alice ",
            LastName: " Smith ",
            Email: " ALICE@example.com ",
            Phone: "+1 (555) 123-4567",
            Company: " Example ",
          },
          {
            FirstName: "Bob",
            LastName: "",
            Email: "",
            Phone: "",
            Company: "",
          },
        ],
        mapping,
        headers,
      });

    expect(response.status).toBe(200);
    expect(response.body.summary).toEqual({
      successfullyImported: 1,
      skippedInvalid: 1,
      skippedDuplicates: 0,
      failed: 0,
    });
    expect(repository.findExistingContacts).toHaveBeenCalledOnce();
    expect(repository.createContacts).toHaveBeenCalledWith([
      {
        firstName: "Alice",
        lastName: "Smith",
        email: "alice@example.com",
        phone: "15551234567",
        company: "Example",
      },
    ]);
  });

  it("skips duplicates found during immediate database revalidation", async () => {
    const repository = createRepository([
      { email: "existing@example.com", phone: null },
    ]);
    repository.createContacts.mockResolvedValue(1);

    const response = await request(createApp(repository))
      .post("/api/imports/import")
      .send({
        rows: [
          {
            FirstName: "Alice",
            LastName: "Smith",
            Email: "EXISTING@example.com",
            Phone: "",
            Company: "",
          },
          {
            FirstName: "Bob",
            LastName: "Jones",
            Email: "bob@example.com",
            Phone: "",
            Company: "",
          },
        ],
        mapping,
        headers,
      });

    expect(response.status).toBe(200);
    expect(response.body.summary).toEqual({
      successfullyImported: 1,
      skippedInvalid: 0,
      skippedDuplicates: 1,
      failed: 0,
    });
    expect(repository.createContacts).toHaveBeenCalledWith([
      {
        firstName: "Bob",
        lastName: "Jones",
        email: "bob@example.com",
        phone: null,
        company: null,
      },
    ]);
  });

  it("does not write when no rows are eligible", async () => {
    const repository = createRepository();

    const response = await request(createApp(repository))
      .post("/api/imports/import")
      .send({
        rows: [
          {
            FirstName: "",
            LastName: "Smith",
            Email: "",
            Phone: "",
            Company: "",
          },
        ],
        mapping,
        headers,
      });

    expect(response.status).toBe(200);
    expect(response.body.summary).toEqual({
      successfullyImported: 0,
      skippedInvalid: 1,
      skippedDuplicates: 0,
      failed: 0,
    });
    expect(repository.createContacts).not.toHaveBeenCalled();
  });

  it("returns a safe failed summary when insertion fails", async () => {
    const repository = createRepository();
    repository.createContacts.mockRejectedValue(new Error("database failure"));

    const response = await request(createApp(repository))
      .post("/api/imports/import")
      .send({
        rows: [
          {
            FirstName: "",
            LastName: "Smith",
            Email: "",
            Phone: "",
            Company: "",
          },
          {
            FirstName: "Alice",
            LastName: "Smith",
            Email: "",
            Phone: "",
            Company: "",
          },
        ],
        mapping,
        headers,
      });

    expect(response.status).toBe(500);
    expect(response.body.error.code).toBe("IMPORT_FAILED");
    expect(response.body.summary).toEqual({
      successfullyImported: 0,
      skippedInvalid: 1,
      skippedDuplicates: 0,
      failed: 1,
    });
    expect(JSON.stringify(response.body)).not.toContain("database failure");
  });

  it("reports all submitted rows failed when database lookup fails", async () => {
    const repository = createRepository();
    repository.findExistingContacts.mockRejectedValue(
      new Error("database lookup failure"),
    );

    const response = await request(createApp(repository))
      .post("/api/imports/import")
      .send({
        rows: [
          {
            FirstName: "Alice",
            LastName: "Smith",
            Email: "",
            Phone: "",
            Company: "",
          },
          {
            FirstName: "Bob",
            LastName: "Jones",
            Email: "",
            Phone: "",
            Company: "",
          },
        ],
        mapping,
        headers,
      });

    expect(response.status).toBe(500);
    expect(response.body.error.code).toBe("IMPORT_FAILED");
    expect(response.body.summary).toEqual({
      successfullyImported: 0,
      skippedInvalid: 0,
      skippedDuplicates: 0,
      failed: 2,
    });
    expect(repository.createContacts).not.toHaveBeenCalled();
    expect(JSON.stringify(response.body)).not.toContain(
      "database lookup failure",
    );
  });

  it("rejects invalid import input", async () => {
    const repository = createRepository();

    const response = await request(createApp(repository))
      .post("/api/imports/import")
      .send({ rows: [], mapping: {} });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("INVALID_IMPORT_INPUT");
    expect(repository.findExistingContacts).not.toHaveBeenCalled();
  });
});
