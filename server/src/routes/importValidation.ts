import { Router, type Request, type Response } from "express";
import type { ContactRepository } from "../services/contactRepository.js";
import {
  validateContacts,
  type ColumnMapping,
} from "../services/contactValidation.js";

const CONTACT_FIELDS = [
  "firstName",
  "lastName",
  "email",
  "phone",
  "company",
] as const;

export function isValidImportRequestBody(
  body: unknown,
): body is {
  rows: Record<string, string>[];
  mapping: ColumnMapping;
  headers: string[];
} {
  if (!body || typeof body !== "object") {
    return false;
  }

  const candidate = body as {
    rows?: unknown;
    mapping?: unknown;
    headers?: unknown;
  };

  if (
    !Array.isArray(candidate.rows) ||
    !Array.isArray(candidate.headers) ||
    !candidate.mapping ||
    typeof candidate.mapping !== "object"
  ) {
    return false;
  }

  if (
    candidate.rows.some(
      (row) =>
        !row ||
        typeof row !== "object" ||
        Array.isArray(row) ||
        Object.values(row).some((value) => typeof value !== "string"),
    )
  ) {
    return false;
  }

  const mapping = candidate.mapping as Record<string, unknown>;
  return CONTACT_FIELDS.every(
    (field) =>
      typeof mapping[field] === "string" &&
      (mapping[field] === "" || mapping[field].trim().length > 0),
  );
}

export function validateMapping(
  mapping: ColumnMapping,
  headers: string[],
): { code: string; message: string } | null {
  if (
    headers.some(
      (header) => typeof header !== "string" || header.trim().length === 0,
    ) ||
    new Set(headers).size !== headers.length
  ) {
    return {
      code: "INVALID_CSV_HEADERS",
      message: "CSV headers must be non-empty and unique.",
    };
  }

  const mappedHeaders = CONTACT_FIELDS.map((field) => mapping[field]).filter(
    Boolean,
  );

  if (new Set(mappedHeaders).size !== mappedHeaders.length) {
    return {
      code: "DUPLICATE_COLUMN_MAPPING",
      message: "A CSV column cannot be mapped to multiple contact fields.",
    };
  }

  const nonexistentHeader = mappedHeaders.find(
    (header) => !headers.includes(header),
  );

  if (nonexistentHeader) {
    return {
      code: "UNKNOWN_CSV_HEADER",
      message: `Mapped CSV column "${nonexistentHeader}" does not exist.`,
    };
  }

  return null;
}

export function createValidationRouter(repository: ContactRepository): Router {
  const router = Router();

  router.post("/validate", async (request: Request, response: Response) => {
    if (!isValidImportRequestBody(request.body)) {
      response.status(400).json({
        error: {
          code: "INVALID_VALIDATION_INPUT",
          message: "Parsed rows and a complete column mapping are required.",
        },
      });
      return;
    }

    const mappingError = validateMapping(
      request.body.mapping,
      request.body.headers,
    );

    if (mappingError) {
      response.status(400).json({
        error: mappingError,
      });
      return;
    }

    try {
      const existingContacts = await repository.findExistingContacts();
      const validation = validateContacts({
        rows: request.body.rows,
        mapping: request.body.mapping,
        existingContacts,
      });

      response.status(200).json(validation);
    } catch (error) {
      console.error("Unable to validate contacts.", error);
      response.status(500).json({
        error: {
          code: "VALIDATION_FAILED",
          message: "The records could not be validated.",
        },
      });
    }
  });

  return router;
}
