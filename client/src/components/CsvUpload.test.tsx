import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import CsvUpload from "./CsvUpload";

interface UploadResult {
  originalFilename: string;
  fileSize: number;
  headers: string[];
  totalRows: number;
  rows: Record<string, string>[];
}

interface ValidationResponse {
  summary: {
    total: number;
    valid: number;
    invalid: number;
    duplicates: number;
  };
  rows: Array<{
    rowNumber: number;
    mappedContact: {
      firstName: string;
      lastName: string;
      email: string;
      phone: string;
      company: string;
    };
    errors: Array<{ field: string; message: string }>;
    duplicateWarnings: Array<{
      field: "email" | "phone";
      message: string;
      source: "uploaded-file" | "database";
      matchingRow?: number;
    }>;
    status: "valid" | "invalid" | "duplicate";
  }>;
}

interface ImportResponse {
  summary: {
    successfullyImported: number;
    skippedInvalid: number;
    skippedDuplicates: number;
    failed: number;
  };
}

function createUploadResult(
  overrides: Partial<UploadResult> = {},
): UploadResult {
  return {
    originalFilename: "contacts.csv",
    fileSize: 40,
    headers: ["firstName", "lastName", "email"],
    totalRows: 1,
    rows: [{ firstName: "Alice", lastName: "Smith", email: "a@example.com" }],
    ...overrides,
  };
}

function createValidationResult(): ValidationResponse {
  return {
    summary: { total: 3, valid: 1, invalid: 1, duplicates: 1 },
    rows: [
      {
        rowNumber: 2,
        mappedContact: {
          firstName: "Alice",
          lastName: "Smith",
          email: "alice@example.com",
          phone: "",
          company: "",
        },
        errors: [],
        duplicateWarnings: [],
        status: "valid",
      },
      {
        rowNumber: 3,
        mappedContact: {
          firstName: "",
          lastName: "Jones",
          email: "bad",
          phone: "",
          company: "",
        },
        errors: [
          { field: "firstName", message: "First Name is required." },
          { field: "email", message: "Email must have a valid email format." },
        ],
        duplicateWarnings: [],
        status: "invalid",
      },
      {
        rowNumber: 4,
        mappedContact: {
          firstName: "Alicia",
          lastName: "Jones",
          email: "alice@example.com",
          phone: "",
          company: "",
        },
        errors: [],
        duplicateWarnings: [
          {
            field: "email",
            message: "Email matches row 2 in this upload.",
            source: "uploaded-file",
            matchingRow: 2,
          },
        ],
        status: "duplicate",
      },
    ],
  };
}

function createImportResponse(): ImportResponse {
  return {
    summary: {
      successfullyImported: 1,
      skippedInvalid: 1,
      skippedDuplicates: 1,
      failed: 0,
    },
  };
}

function mockUpload(
  result: UploadResult,
  validationResult: ValidationResponse = createValidationResult(),
  importResult: ImportResponse = createImportResponse(),
) {
  const fetchMock = vi.fn().mockImplementation(async (url: string) => ({
      ok: true,
      json: async () =>
        url === "/api/imports/upload"
          ? result
          : url === "/api/imports/validate"
            ? validationResult
            : importResult,
    }));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function selectCsvFile(filename = "contacts.csv") {
  const file = new File(["firstName,lastName"], filename, {
    type: "text/csv",
  });
  fireEvent.change(screen.getByLabelText("Select CSV file"), {
    target: { files: [file] },
  });
}

async function uploadCsv(filename = "contacts.csv") {
  selectCsvFile(filename);
  fireEvent.click(screen.getByRole("button", { name: "Upload and parse" }));
  await screen.findByRole("table");
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("CsvUpload", () => {
  it("shows selected file details and allows removal", () => {
    render(<CsvUpload />);
    selectCsvFile();

    expect(screen.getByText("contacts.csv")).toBeInTheDocument();
    expect(screen.getByText("18 B")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(screen.queryByText("contacts.csv")).not.toBeInTheDocument();
  });

  it("rejects a non-CSV file", () => {
    render(<CsvUpload />);

    const file = new File(["data"], "contacts.txt", { type: "text/plain" });
    fireEvent.change(screen.getByLabelText("Select CSV file"), {
      target: { files: [file] },
    });

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Only .csv files are accepted.",
    );
  });

  it("renders a successful preview with 20 rows and empty cell handling", async () => {
    const rows = Array.from({ length: 25 }, (_, index) => ({
      firstName: index === 0 ? "" : `Person${index}`,
      lastName: "Smith",
      email: "",
    }));
    mockUpload(
      createUploadResult({
        totalRows: 25,
        rows,
      }),
    );
    render(<CsvUpload />);

    await uploadCsv();

    expect(screen.getByText("contacts.csv · 40 B")).toBeInTheDocument();
    expect(screen.getByText("25")).toBeInTheDocument();
    expect(screen.getByText("3")).toBeInTheDocument();
    expect(screen.getByText("Showing the first 20 of 25 rows.")).toBeInTheDocument();
    expect(within(screen.getByRole("table")).getAllByRole("row")).toHaveLength(21);
    expect(screen.getAllByLabelText("Empty cell").length).toBeGreaterThan(0);
  });

  it("automatically suggests common column mapping variations", async () => {
    mockUpload(
      createUploadResult({
        headers: [
          "first_name",
          "last_name",
          "emailAddress",
          "phoneNumber",
          "companyName",
        ],
        rows: [
          {
            first_name: "Alice",
            last_name: "Smith",
            emailAddress: "a@example.com",
            phoneNumber: "123",
            companyName: "Example",
          },
        ],
      }),
    );
    render(<CsvUpload />);
    await uploadCsv();
    fireEvent.click(
      screen.getByRole("button", { name: "Continue to column mapping" }),
    );

    expect(screen.getByLabelText("First Name")).toHaveValue("first_name");
    expect(screen.getByLabelText("Last Name")).toHaveValue("last_name");
    expect(screen.getByLabelText("Email")).toHaveValue("emailAddress");
    expect(screen.getByLabelText("Phone")).toHaveValue("phoneNumber");
    expect(screen.getByLabelText("Company")).toHaveValue("companyName");
  });

  it("allows manual mapping changes and updates the mapped preview", async () => {
    mockUpload(
      createUploadResult({
        headers: ["firstName", "lastName", "email", "workplace"],
        rows: [
          {
            firstName: "Alice",
            lastName: "Smith",
            email: "a@example.com",
            workplace: "Example",
          },
        ],
      }),
    );
    render(<CsvUpload />);
    await uploadCsv();
    fireEvent.click(
      screen.getByRole("button", { name: "Continue to column mapping" }),
    );

    fireEvent.change(screen.getByLabelText("First Name"), {
      target: { value: "workplace" },
    });

    expect(screen.getByLabelText("First Name")).toHaveValue("workplace");
    expect(screen.getByText("Mapped to First Name")).toBeInTheDocument();
  });

  it("automatically revalidates after a mapping change", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () =>
          createUploadResult({
            headers: ["firstName", "lastName", "email", "workplace"],
            rows: [
              {
                firstName: "Alice",
                lastName: "Smith",
                email: "a@example.com",
                workplace: "Example",
              },
            ],
          }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => createValidationResult(),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => createValidationResult(),
      });
    vi.stubGlobal("fetch", fetchMock);
    render(<CsvUpload />);
    await uploadCsv();

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    fireEvent.click(
      screen.getByRole("button", { name: "Continue to column mapping" }),
    );
    fireEvent.change(screen.getByLabelText("First Name"), {
      target: { value: "workplace" },
    });

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    const validationRequest = fetchMock.mock.calls[2][1] as RequestInit;
    const validationBody = JSON.parse(
      validationRequest.body as string,
    ) as {
      mapping: { firstName: string };
      headers: string[];
    };
    expect(validationBody.mapping.firstName).toBe("workplace");
    expect(validationBody.headers).toContain("workplace");
  });

  it("clearly reports missing required mappings", async () => {
    mockUpload(
      createUploadResult({
        headers: ["email", "company"],
        rows: [{ email: "a@example.com", company: "Example" }],
      }),
    );
    render(<CsvUpload />);
    await uploadCsv();
    fireEvent.click(
      screen.getByRole("button", { name: "Continue to column mapping" }),
    );

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Required mappings missing: First Name, Last Name.",
    );
  });

  it("prevents a CSV column from being mapped twice", async () => {
    mockUpload(createUploadResult());
    render(<CsvUpload />);
    await uploadCsv();
    fireEvent.click(
      screen.getByRole("button", { name: "Continue to column mapping" }),
    );

    fireEvent.change(screen.getByLabelText("First Name"), {
      target: { value: "email" },
    });

    expect(screen.getByLabelText("First Name")).toHaveValue("firstName");
    expect(
      screen.queryByRole("button", { name: "Validating..." }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Validate records" }),
    ).toBeEnabled();
    const lastNameSelect = screen.getByLabelText("Last Name");
    expect(
      within(lastNameSelect).getByRole("option", { name: "email" }),
    ).toBeDisabled();
  });

  it("removes the current file and uploads a replacement CSV", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => createUploadResult(),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => createValidationResult(),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () =>
          createUploadResult({
            originalFilename: "replacement.csv",
            headers: ["firstName", "lastName"],
            rows: [{ firstName: "Bob", lastName: "Jones" }],
          }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => createValidationResult(),
      });
    vi.stubGlobal("fetch", fetchMock);
    render(<CsvUpload />);

    await uploadCsv();
    fireEvent.click(
      screen.getByRole("button", { name: "Remove and upload another" }),
    );
    await uploadCsv("replacement.csv");

    expect(screen.getByText("replacement.csv · 40 B")).toBeInTheDocument();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(4));
  });

  it("shows validation summaries, row problems, and filters", async () => {
    mockUpload(createUploadResult(), createValidationResult());
    render(<CsvUpload />);
    await uploadCsv();
    fireEvent.click(
      screen.getByRole("button", { name: "Continue to column mapping" }),
    );
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Validate records" }),
      ).toBeEnabled(),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Validate records" }),
    );

    await screen.findByText("Validation summary");
    expect(screen.getByTestId("valid-count")).toHaveTextContent("1");
    expect(screen.getByTestId("invalid-count")).toHaveTextContent("1");
    expect(screen.getByTestId("duplicates-count")).toHaveTextContent("1");

    fireEvent.click(screen.getByTestId("valid-count"));
    expect(screen.getByText(/Row 2/)).toBeInTheDocument();
    expect(screen.queryByText(/Row 3/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId("all-count"));
    expect(screen.getByText(/Row 2/)).toBeInTheDocument();
    expect(screen.getByText(/Row 3/)).toBeInTheDocument();
    expect(screen.getByText(/Row 4/)).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("invalid-count"));
    expect(screen.getByText(/Row 3/)).toBeInTheDocument();
    expect(screen.queryByText(/Row 2/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId("duplicates-count"));
    expect(screen.getByText(/Row 4/)).toBeInTheDocument();
    expect(screen.queryByText(/Row 3/)).not.toBeInTheDocument();
  });

  it("shows import confirmation and a clear import summary", async () => {
    mockUpload(createUploadResult(), createValidationResult());
    render(<CsvUpload />);
    await uploadCsv();
    fireEvent.click(
      screen.getByRole("button", { name: "Continue to column mapping" }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Validate records" }),
    );
    await screen.findByText("Validation summary");
    fireEvent.click(
      screen.getByRole("button", { name: "Continue to import" }),
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Import eligible contacts" }),
    );
    expect(
      screen.getByText("Import 1 eligible contact?"),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Confirm import" }));

    await screen.findByText("Import summary");
    expect(screen.getByText("Successfully imported")).toBeInTheDocument();
    expect(screen.getByText("Skipped invalid")).toBeInTheDocument();
    expect(screen.getByText("Skipped duplicates")).toBeInTheDocument();
    expect(screen.getByText("Failed")).toBeInTheDocument();
    expect(screen.getByText("Import completed.")).toBeInTheDocument();
  });

  it("disables import when no rows are eligible", async () => {
    const validationResult = createValidationResult();
    validationResult.summary.valid = 0;
    mockUpload(createUploadResult(), validationResult);
    render(<CsvUpload />);
    await uploadCsv();
    fireEvent.click(
      screen.getByRole("button", { name: "Continue to column mapping" }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Validate records" }),
    );
    await screen.findByText("Validation summary");

    expect(
      screen.getByRole("button", { name: "Continue to import" }),
    ).toBeDisabled();
  });

  it("shows a safe import failure summary", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => createUploadResult(),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => createValidationResult(),
      })
      .mockResolvedValueOnce({
        ok: false,
        json: async () => ({
          error: { message: "The contacts could not be imported." },
          summary: {
            successfullyImported: 0,
            skippedInvalid: 0,
            skippedDuplicates: 0,
            failed: 1,
          },
        }),
      });
    vi.stubGlobal("fetch", fetchMock);
    render(<CsvUpload />);
    await uploadCsv();
    fireEvent.click(
      screen.getByRole("button", { name: "Continue to column mapping" }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Validate records" }),
    );
    await screen.findByText("Validation summary");
    fireEvent.click(
      screen.getByRole("button", { name: "Continue to import" }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Import eligible contacts" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Confirm import" }));

    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(
        "The contacts could not be imported.",
      ),
    );
    expect(screen.getByText("Import summary")).toBeInTheDocument();
  });

  it("prevents repeated import submissions while importing", async () => {
    let resolveImport!: (response: {
      ok: boolean;
      json: () => Promise<ImportResponse>;
    }) => void;
    const pendingImport = new Promise<{
      ok: boolean;
      json: () => Promise<ImportResponse>;
    }>((resolve) => {
      resolveImport = resolve;
    });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => createUploadResult(),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => createValidationResult(),
      })
      .mockReturnValueOnce(pendingImport);
    vi.stubGlobal("fetch", fetchMock);
    render(<CsvUpload />);
    await uploadCsv();
    fireEvent.click(
      screen.getByRole("button", { name: "Continue to column mapping" }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Validate records" }),
    );
    await screen.findByText("Validation summary");
    fireEvent.click(
      screen.getByRole("button", { name: "Continue to import" }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Import eligible contacts" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Confirm import" }));

    expect(
      screen.getByRole("button", { name: "Importing..." }),
    ).toBeDisabled();
    expect(fetchMock).toHaveBeenCalledTimes(3);

    resolveImport({
      ok: true,
      json: async () => createImportResponse(),
    });
    await screen.findByText("Import summary");
  });

  it("shows a loading state while parsing", () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockReturnValue(new Promise(() => undefined)),
    );
    render(<CsvUpload />);
    selectCsvFile();
    fireEvent.click(screen.getByRole("button", { name: "Upload and parse" }));

    expect(screen.getByRole("button", { name: "Parsing CSV..." })).toBeDisabled();
  });

  it("shows an API error message", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        json: async () => ({
          error: { message: "The CSV file is empty." },
        }),
      }),
    );
    render(<CsvUpload />);
    selectCsvFile("empty.csv");
    fireEvent.click(screen.getByRole("button", { name: "Upload and parse" }));

    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(
        "The CSV file is empty.",
      ),
    );
  });
});
