import { describe, expect, it } from "vitest";
import { validateContacts } from "./contactValidation.js";

const mapping = {
  firstName: "First Name",
  lastName: "Last Name",
  email: "Email",
  phone: "Phone",
  company: "Company",
};

describe("validateContacts", () => {
  it("reports missing first and last names", () => {
    const result = validateContacts({
      rows: [{ "First Name": " ", "Last Name": "", Email: "", Phone: "" }],
      mapping,
      existingContacts: [],
    });

    expect(result.rows[0].errors.map((error) => error.field)).toEqual([
      "firstName",
      "lastName",
    ]);
    expect(result.rows[0].status).toBe("invalid");
  });

  it("reports invalid email and multiple errors in one row", () => {
    const result = validateContacts({
      rows: [
        {
          "First Name": "Alice",
          "Last Name": "",
          Email: "not-an-email",
          Phone: "123",
        },
      ],
      mapping,
      existingContacts: [],
    });

    expect(result.rows[0].errors.map((error) => error.field)).toEqual([
      "lastName",
      "email",
      "phone",
    ]);
  });

  it("accepts empty optional email and phone", () => {
    const result = validateContacts({
      rows: [
        {
          "First Name": " Alice ",
          "Last Name": " Smith ",
          Email: " ",
          Phone: "",
        },
      ],
      mapping,
      existingContacts: [],
    });

    expect(result.rows[0].status).toBe("valid");
    expect(result.rows[0].mappedContact).toMatchObject({
      firstName: "Alice",
      lastName: "Smith",
      email: "",
      phone: "",
    });
  });

  it("normalizes email and phone values", () => {
    const result = validateContacts({
      rows: [
        {
          "First Name": "Alice",
          "Last Name": "Smith",
          Email: " Alice.Smith@Example.COM ",
          Phone: "+1 (555) 123-4567",
        },
      ],
      mapping,
      existingContacts: [],
    });

    expect(result.rows[0].mappedContact.email).toBe("alice.smith@example.com");
    expect(result.rows[0].mappedContact.phone).toBe("15551234567");
  });

  it("rejects invalid phone characters", () => {
    const result = validateContacts({
      rows: [
        {
          "First Name": "Alice",
          "Last Name": "Smith",
          Email: "",
          Phone: "abc1234567",
        },
      ],
      mapping,
      existingContacts: [],
    });

    expect(result.rows[0].errors).toEqual([
      {
        field: "phone",
        message: "Phone must contain between 7 and 15 digits.",
      },
    ]);
  });

  it("detects email and phone duplicates within the upload", () => {
    const result = validateContacts({
      rows: [
        {
          "First Name": "Alice",
          "Last Name": "Smith",
          Email: "alice@example.com",
          Phone: "+1 555 123 4567",
        },
        {
          "First Name": "Alicia",
          "Last Name": "Jones",
          Email: " ALICE@example.com ",
          Phone: "1-555-123-4567",
        },
      ],
      mapping,
      existingContacts: [],
    });

    expect(result.rows[1].status).toBe("duplicate");
    expect(result.rows[1].duplicateWarnings).toHaveLength(2);
    expect(result.rows[1].duplicateWarnings[0].matchingRow).toBe(2);
  });

  it("detects normalized duplicates against database contacts", () => {
    const result = validateContacts({
      rows: [
        {
          "First Name": "Alice",
          "Last Name": "Smith",
          Email: "ALICE@example.com",
          Phone: "+1 (555) 123-4567",
        },
      ],
      mapping,
      existingContacts: [
        {
          email: "alice@example.com",
          phone: "15551234567",
        },
      ],
    });

    expect(result.rows[0].duplicateWarnings).toHaveLength(2);
    expect(
      result.rows[0].duplicateWarnings.every(
        (warning) => warning.source === "database",
      ),
    ).toBe(true);
  });

  it("reports both within-file and database duplicate matches", () => {
    const result = validateContacts({
      rows: [
        {
          "First Name": "Alice",
          "Last Name": "Smith",
          Email: "alice@example.com",
          Phone: "+1 (555) 123-4567",
        },
        {
          "First Name": "Alicia",
          "Last Name": "Jones",
          Email: "ALICE@example.com",
          Phone: "1-555-123-4567",
        },
      ],
      mapping,
      existingContacts: [
        {
          email: "alice@example.com",
          phone: "15551234567",
        },
      ],
    });

    expect(result.rows[1].duplicateWarnings).toEqual([
      expect.objectContaining({
        field: "email",
        source: "uploaded-file",
      }),
      expect.objectContaining({
        field: "email",
        source: "database",
      }),
      expect.objectContaining({
        field: "phone",
        source: "uploaded-file",
      }),
      expect.objectContaining({
        field: "phone",
        source: "database",
      }),
    ]);
  });

  it("returns correct summary counts", () => {
    const result = validateContacts({
      rows: [
        {
          "First Name": "Alice",
          "Last Name": "Smith",
          Email: "alice@example.com",
          Phone: "",
        },
        {
          "First Name": "",
          "Last Name": "Jones",
          Email: "bad",
          Phone: "",
        },
        {
          "First Name": "Alicia",
          "Last Name": "Jones",
          Email: "ALICE@example.com",
          Phone: "",
        },
      ],
      mapping,
      existingContacts: [],
    });

    expect(result.summary).toEqual({
      total: 3,
      valid: 1,
      invalid: 1,
      duplicates: 1,
    });
  });
});
