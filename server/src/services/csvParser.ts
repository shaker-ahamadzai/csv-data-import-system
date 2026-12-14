import { readFile } from "node:fs/promises";
import { parse } from "csv-parse/sync";

export type CsvRow = Record<string, string>;

export interface ParsedCsv {
  headers: string[];
  rows: CsvRow[];
}

export class CsvParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CsvParseError";
  }
}

export async function parseCsvFile(filePath: string): Promise<ParsedCsv> {
  let content: string;

  try {
    content = await readFile(filePath, "utf8");
  } catch {
    throw new Error("Unable to read uploaded CSV");
  }

  if (content.trim().length === 0) {
    throw new CsvParseError("The CSV file is empty.");
  }

  let headers: string[] = [];

  try {
    const rows = parse(content, {
      bom: true,
      columns: (columnHeaders: string[]) => {
        headers = columnHeaders;

        if (
          headers.length === 0 ||
          headers.some((header) => header.trim().length === 0) ||
          new Set(headers).size !== headers.length
        ) {
          throw new CsvParseError(
            "CSV headers must have non-empty, unique names.",
          );
        }

        return headers;
      },
      relax_column_count: false,
      relax_quotes: false,
      skip_empty_lines: true,
    }) as CsvRow[];

    return { headers, rows };
  } catch (error) {
    if (error instanceof CsvParseError) {
      throw error;
    }

    throw new CsvParseError("The CSV content is malformed.");
  }
}
