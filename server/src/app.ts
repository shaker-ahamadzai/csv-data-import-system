import express, {
  type ErrorRequestHandler,
  type Request,
  type Response,
} from "express";
import type { ContactRepository } from "./services/contactRepository.js";
import { healthRouter } from "./routes/health.js";
import { importsRouter } from "./routes/imports.js";
import { createValidationRouter } from "./routes/importValidation.js";
import { createImportRouter } from "./routes/importExecution.js";

const emptyContactRepository: ContactRepository = {
  async findExistingContacts() {
    return [];
  },
  async createContacts() {
    return 0;
  },
};

interface BodyParserError extends Error {
  type?: string;
  status?: number;
}

function isBodyParserError(error: unknown): error is BodyParserError {
  return (
    error instanceof Error &&
    (error as BodyParserError).type !== undefined
  );
}

const handleBodyParserError: ErrorRequestHandler = (
  error: unknown,
  _request: Request,
  response: Response,
  _next,
) => {
  if (isBodyParserError(error)) {
    if (error.type === "entity.too.large") {
      response.status(413).json({
        error: {
          code: "REQUEST_TOO_LARGE",
          message: "The validation request is too large.",
        },
      });
      return;
    }

    if (
      error.type === "entity.parse.failed" ||
      error instanceof SyntaxError
    ) {
      response.status(400).json({
        error: {
          code: "INVALID_JSON",
          message: "The request body contains malformed JSON.",
        },
      });
      return;
    }
  }

  response.status(500).json({
    error: {
      code: "REQUEST_FAILED",
      message: "The request could not be processed.",
    },
  });
};

export function createApp(
  contactRepository: ContactRepository = emptyContactRepository,
) {
  const app = express();

  app.use(express.json({ limit: "12mb" }));
  app.use("/api/health", healthRouter);
  app.use("/api/imports", importsRouter);
  app.use("/api/imports", createValidationRouter(contactRepository));
  app.use("/api/imports", createImportRouter(contactRepository));
  app.use(handleBodyParserError);

  return app;
}
