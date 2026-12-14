import { Router, type Request, type Response } from "express";
import type {
  ContactRepository,
  ContactToImport,
} from "../services/contactRepository.js";
import {
  isValidImportRequestBody,
  validateMapping,
} from "./importValidation.js";
import { validateContacts } from "../services/contactValidation.js";

interface ImportSummary {
  successfullyImported: number;
  skippedInvalid: number;
  skippedDuplicates: number;
  failed: number;
}

function toContactForImport(
  mappedContact: {
    firstName: string;
    lastName: string;
    email: string;
    phone: string;
    company: string;
  },
): ContactToImport {
  return {
    firstName: mappedContact.firstName,
    lastName: mappedContact.lastName,
    email: mappedContact.email || null,
    phone: mappedContact.phone || null,
    company: mappedContact.company || null,
  };
}

export function createImportRouter(repository: ContactRepository): Router {
  const router = Router();

  router.post("/import", async (request: Request, response: Response) => {
    if (!isValidImportRequestBody(request.body)) {
      response.status(400).json({
        error: {
          code: "INVALID_IMPORT_INPUT",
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

    let skippedInvalid = 0;
    let skippedDuplicates = 0;
    let eligibleCount = 0;
    let validationCompleted = false;

    try {
      const existingContacts = await repository.findExistingContacts();
      const validation = validateContacts({
        rows: request.body.rows,
        mapping: request.body.mapping,
        existingContacts,
      });
      validationCompleted = true;

      skippedInvalid = validation.rows.filter(
        (row) => row.status === "invalid",
      ).length;
      skippedDuplicates = validation.rows.filter(
        (row) => row.status === "duplicate",
      ).length;

      const eligibleContacts = validation.rows
        .filter((row) => row.status === "valid")
        .map((row) => toContactForImport(row.mappedContact));
      eligibleCount = eligibleContacts.length;

      const successfullyImported =
        eligibleContacts.length === 0
          ? 0
          : await repository.createContacts(eligibleContacts);

      response.status(200).json({
        summary: {
          successfullyImported,
          skippedInvalid,
          skippedDuplicates,
          failed: 0,
        } satisfies ImportSummary,
      });
    } catch (error) {
      console.error("Unable to import contacts.", error);
      response.status(500).json({
        error: {
          code: "IMPORT_FAILED",
          message: "The contacts could not be imported.",
        },
        summary: {
          successfullyImported: 0,
          skippedInvalid,
          skippedDuplicates,
          failed: validationCompleted
            ? eligibleCount
            : request.body.rows.length,
        } satisfies ImportSummary,
      });
    }
  });

  return router;
}
