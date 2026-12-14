import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import type { ContactRepository } from "../services/contactRepository.js";

const repository: ContactRepository = {
  async findExistingContacts() {
    return [{ email: "existing@example.com", phone: "15551234567" }];
  },
  async createContacts() {
    return 0;
  },
};

describe("POST /api/imports/validate", () => {
  const validMapping = {
    firstName: "FirstName",
    lastName: "LastName",
    email: "Email",
    phone: "Phone",
    company: "",
  };

  it("returns structured validation results", async () => {
    const response = await request(createApp(repository))
      .post("/api/imports/validate")
      .send({
        rows: [
          {
            FirstName: "Alice",
            LastName: "Smith",
            Email: "EXISTING@example.com",
            Phone: "",
          },
        ],
        mapping: {
          firstName: "FirstName",
          lastName: "LastName",
          email: "Email",
          phone: "Phone",
          company: "",
        },
        headers: ["FirstName", "LastName", "Email", "Phone"],
      });

    expect(response.status).toBe(200);
    expect(response.body.summary).toEqual({
      total: 1,
      valid: 0,
      invalid: 0,
      duplicates: 1,
    });
    expect(response.body.rows[0].mappedContact.email).toBe(
      "existing@example.com",
    );
    expect(response.body.rows[0].duplicateWarnings[0].source).toBe(
      "database",
    );
  });

  it("rejects invalid request input", async () => {
    const response = await request(createApp(repository))
      .post("/api/imports/validate")
      .send({ rows: [], mapping: {} });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("INVALID_VALIDATION_INPUT");
  });

  it("accepts validation requests larger than 100 KB", async () => {
    const response = await request(createApp(repository))
      .post("/api/imports/validate")
      .send({
        rows: [
          {
            FirstName: "A".repeat(150 * 1024),
            LastName: "Smith",
            Email: "",
            Phone: "",
          },
        ],
        mapping: validMapping,
        headers: ["FirstName", "LastName", "Email", "Phone"],
      });

    expect(response.status).toBe(200);
    expect(response.body.summary.total).toBe(1);
  });

  it("rejects duplicate backend column mappings", async () => {
    const response = await request(createApp(repository))
      .post("/api/imports/validate")
      .send({
        rows: [
          {
            FirstName: "Alice",
            LastName: "Smith",
            Email: "",
            Phone: "",
          },
        ],
        mapping: {
          ...validMapping,
          lastName: "FirstName",
        },
        headers: ["FirstName", "LastName", "Email", "Phone"],
      });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("DUPLICATE_COLUMN_MAPPING");
  });

  it("rejects mappings to nonexistent CSV headers", async () => {
    const response = await request(createApp(repository))
      .post("/api/imports/validate")
      .send({
        rows: [
          {
            FirstName: "Alice",
            LastName: "Smith",
            Email: "",
            Phone: "",
          },
        ],
        mapping: {
          ...validMapping,
          email: "MissingEmail",
        },
        headers: ["FirstName", "LastName", "Email", "Phone"],
      });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("UNKNOWN_CSV_HEADER");
  });

  it("returns a safe JSON error for malformed JSON", async () => {
    const response = await request(createApp(repository))
      .post("/api/imports/validate")
      .set("Content-Type", "application/json")
      .send('{"rows":');

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      error: {
        code: "INVALID_JSON",
        message: "The request body contains malformed JSON.",
      },
    });
    expect(JSON.stringify(response.body)).not.toContain("stack");
  });

  it("returns a safe JSON error for oversized requests", async () => {
    const response = await request(createApp(repository))
      .post("/api/imports/validate")
      .set("Content-Type", "application/json")
      .send("x".repeat(12 * 1024 * 1024 + 1));

    expect(response.status).toBe(413);
    expect(response.body).toEqual({
      error: {
        code: "REQUEST_TOO_LARGE",
        message: "The validation request is too large.",
      },
    });
    expect(JSON.stringify(response.body)).not.toContain("stack");
  });
});
