export type ContactField =
  | "firstName"
  | "lastName"
  | "email"
  | "phone"
  | "company";

export type ColumnMapping = Record<ContactField, string>;

export interface ValidationError {
  field: ContactField;
  message: string;
}

export interface DuplicateWarning {
  field: "email" | "phone";
  message: string;
  source: "uploaded-file" | "database";
  matchingRow?: number;
}

export interface ValidatedRow {
  rowNumber: number;
  mappedContact: {
    firstName: string;
    lastName: string;
    email: string;
    phone: string;
    company: string;
  };
  errors: ValidationError[];
  duplicateWarnings: DuplicateWarning[];
  status: "valid" | "invalid" | "duplicate";
}

export interface ValidationSummary {
  total: number;
  valid: number;
  invalid: number;
  duplicates: number;
}

export interface ValidationResponse {
  summary: ValidationSummary;
  rows: ValidatedRow[];
}

interface ExistingContact {
  email: string | null;
  phone: string | null;
}

interface ValidationInput {
  rows: Record<string, string>[];
  mapping: ColumnMapping;
  existingContacts: ExistingContact[];
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

function normalizePhone(value: string): string {
  return value.replace(/\D/g, "");
}

function isValidPhone(value: string): boolean {
  if (!/^\+?[0-9().\s-]+$/.test(value)) {
    return false;
  }

  const digits = normalizePhone(value);
  return digits.length >= 7 && digits.length <= 15;
}

function mapRow(
  row: Record<string, string>,
  mapping: ColumnMapping,
): ValidatedRow["mappedContact"] {
  const valueFor = (field: ContactField): string =>
    mapping[field] ? String(row[mapping[field]] ?? "").trim() : "";

  return {
    firstName: valueFor("firstName"),
    lastName: valueFor("lastName"),
    email: normalizeEmail(valueFor("email")),
    phone: normalizePhone(valueFor("phone")),
    company: valueFor("company"),
  };
}

function validateRow(
  mappedContact: ValidatedRow["mappedContact"],
  rawPhone: string,
): ValidationError[] {
  const errors: ValidationError[] = [];

  if (!mappedContact.firstName) {
    errors.push({
      field: "firstName",
      message: "First Name is required.",
    });
  }

  if (!mappedContact.lastName) {
    errors.push({
      field: "lastName",
      message: "Last Name is required.",
    });
  }

  if (mappedContact.email && !EMAIL_PATTERN.test(mappedContact.email)) {
    errors.push({
      field: "email",
      message: "Email must have a valid email format.",
    });
  }

  if (rawPhone && !isValidPhone(rawPhone)) {
    errors.push({
      field: "phone",
      message: "Phone must contain between 7 and 15 digits.",
    });
  }

  return errors;
}

function findUploadedDuplicate(
  field: "email" | "phone",
  value: string,
  previousValues: Map<string, number>,
): DuplicateWarning | null {
  if (!value) {
    return null;
  }

  const matchingRow = previousValues.get(value);

  if (!matchingRow) {
    return null;
  }

  return {
    field,
    message: `${field === "email" ? "Email" : "Phone"} matches row ${matchingRow} in this upload.`,
    source: "uploaded-file",
    matchingRow,
  };
}

export function validateContacts(input: ValidationInput): ValidationResponse {
  const previousEmails = new Map<string, number>();
  const previousPhones = new Map<string, number>();
  const existingEmails = new Set(
    input.existingContacts
      .map((contact) => normalizeEmail(contact.email ?? ""))
      .filter(Boolean),
  );
  const existingPhones = new Set(
    input.existingContacts
      .map((contact) => normalizePhone(contact.phone ?? ""))
      .filter(Boolean),
  );

  const rows = input.rows.map((row, index) => {
    const rowNumber = index + 2;
    const mappedContact = mapRow(row, input.mapping);
    const rawPhone = input.mapping.phone
      ? String(row[input.mapping.phone] ?? "").trim()
      : "";
    const errors = validateRow(mappedContact, rawPhone);
    const duplicateWarnings: DuplicateWarning[] = [];

    const emailDuplicate = findUploadedDuplicate(
      "email",
      mappedContact.email,
      previousEmails,
    );
    const phoneDuplicate = findUploadedDuplicate(
      "phone",
      mappedContact.phone,
      previousPhones,
    );

    if (emailDuplicate) {
      duplicateWarnings.push(emailDuplicate);
    }
    if (mappedContact.email && existingEmails.has(mappedContact.email)) {
      duplicateWarnings.push({
        field: "email",
        message: "Email matches an existing database contact.",
        source: "database",
      });
    }

    if (phoneDuplicate) {
      duplicateWarnings.push(phoneDuplicate);
    }
    if (mappedContact.phone && existingPhones.has(mappedContact.phone)) {
      duplicateWarnings.push({
        field: "phone",
        message: "Phone matches an existing database contact.",
        source: "database",
      });
    }

    if (mappedContact.email) {
      previousEmails.set(mappedContact.email, rowNumber);
    }
    if (mappedContact.phone) {
      previousPhones.set(mappedContact.phone, rowNumber);
    }

    const status = errors.length
      ? "invalid"
      : duplicateWarnings.length
        ? "duplicate"
        : "valid";

    return {
      rowNumber,
      mappedContact,
      errors,
      duplicateWarnings,
      status,
    } satisfies ValidatedRow;
  });

  return {
    summary: {
      total: rows.length,
      valid: rows.filter((row) => row.status === "valid").length,
      invalid: rows.filter((row) => row.status === "invalid").length,
      duplicates: rows.filter((row) => row.duplicateWarnings.length > 0).length,
    },
    rows,
  };
}
