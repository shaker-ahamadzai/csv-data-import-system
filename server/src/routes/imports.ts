import { randomUUID } from "node:crypto";
import { unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname } from "node:path";
import { Router, type Request, type Response } from "express";
import multer, { MulterError } from "multer";
import { CsvParseError, parseCsvFile } from "../services/csvParser.js";

const MAX_FILE_SIZE = 5 * 1024 * 1024;

class InvalidCsvFileError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidCsvFileError";
  }
}

const upload = multer({
  storage: multer.diskStorage({
    destination: tmpdir(),
    filename: (_request, _file, callback) => {
      callback(null, `${randomUUID()}.csv`);
    },
  }),
  limits: {
    fileSize: MAX_FILE_SIZE,
  },
  fileFilter: (_request, file, callback) => {
    if (extname(file.originalname).toLowerCase() !== ".csv") {
      callback(new InvalidCsvFileError("Only .csv files are accepted."));
      return;
    }

    callback(null, true);
  },
});

async function removeTemporaryFile(filePath: string): Promise<void> {
  try {
    await unlink(filePath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      console.error("Unable to remove temporary CSV upload.", error);
    }
  }
}

function sendUploadError(
  response: Response,
  error: unknown,
): Response {
  if (error instanceof InvalidCsvFileError) {
    return response.status(400).json({
      error: {
        code: "INVALID_FILE_TYPE",
        message: error.message,
      },
    });
  }

  if (error instanceof CsvParseError) {
    return response.status(400).json({
      error: {
        code: "INVALID_CSV",
        message: error.message,
      },
    });
  }

  if (error instanceof MulterError && error.code === "LIMIT_FILE_SIZE") {
    return response.status(413).json({
      error: {
        code: "FILE_TOO_LARGE",
        message: "CSV files must be 5 MB or smaller.",
      },
    });
  }

  console.error("Unexpected CSV upload error.", error);
  return response.status(500).json({
    error: {
      code: "UPLOAD_FAILED",
      message: "The CSV file could not be uploaded.",
    },
  });
}

export const importsRouter = Router();

importsRouter.post("/upload", (request: Request, response: Response) => {
  upload.single("file")(request, response, async (uploadError?: unknown) => {
    if (uploadError) {
      sendUploadError(response, uploadError);
      return;
    }

    if (!request.file) {
      response.status(400).json({
        error: {
          code: "FILE_REQUIRED",
          message: "A CSV file is required.",
        },
      });
      return;
    }

    const temporaryFilePath = request.file.path;

    try {
      const parsedCsv = await parseCsvFile(temporaryFilePath);

      response.status(200).json({
        originalFilename: request.file.originalname,
        fileSize: request.file.size,
        headers: parsedCsv.headers,
        totalRows: parsedCsv.rows.length,
        rows: parsedCsv.rows,
      });
    } catch (error) {
      sendUploadError(response, error);
    } finally {
      await removeTemporaryFile(temporaryFilePath);
    }
  });
});
