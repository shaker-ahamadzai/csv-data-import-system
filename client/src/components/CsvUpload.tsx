import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from "react";

interface UploadResult {
  originalFilename: string;
  fileSize: number;
  headers: string[];
  totalRows: number;
  rows: Record<string, string>[];
}

interface ApiError {
  error?: {
    message?: string;
  };
  summary?: ImportSummary;
}

interface ValidationRow {
  rowNumber: number;
  mappedContact: {
    firstName: string;
    lastName: string;
    email: string;
    phone: string;
    company: string;
  };
  errors: Array<{ field: ContactField; message: string }>;
  duplicateWarnings: Array<{
    field: "email" | "phone";
    message: string;
    source: "uploaded-file" | "database";
    matchingRow?: number;
  }>;
  status: "valid" | "invalid" | "duplicate";
}

interface ValidationResponse {
  summary: {
    total: number;
    valid: number;
    invalid: number;
    duplicates: number;
  };
  rows: ValidationRow[];
}

interface ImportSummary {
  successfullyImported: number;
  skippedInvalid: number;
  skippedDuplicates: number;
  failed: number;
}

interface ImportResponse {
  summary: ImportSummary;
}

type WorkflowStep =
  | "upload"
  | "preview"
  | "mapping"
  | "validation"
  | "import";
type ContactField = "firstName" | "lastName" | "email" | "phone" | "company";
type ColumnMapping = Record<ContactField, string>;

interface FieldDefinition {
  key: ContactField;
  label: string;
  required: boolean;
  aliases: string[];
}

const FIELD_DEFINITIONS: FieldDefinition[] = [
  {
    key: "firstName",
    label: "First Name",
    required: true,
    aliases: ["firstname"],
  },
  {
    key: "lastName",
    label: "Last Name",
    required: true,
    aliases: ["lastname"],
  },
  {
    key: "email",
    label: "Email",
    required: false,
    aliases: ["email", "emailaddress"],
  },
  {
    key: "phone",
    label: "Phone",
    required: false,
    aliases: ["phone", "phonenumber", "mobile"],
  },
  {
    key: "company",
    label: "Company",
    required: false,
    aliases: ["company", "companyname"],
  },
];

const EMPTY_MAPPING: ColumnMapping = {
  firstName: "",
  lastName: "",
  email: "",
  phone: "",
  company: "",
};

function normalizeHeader(header: string): string {
  return header.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function suggestColumnMappings(headers: string[]): ColumnMapping {
  const mapping = { ...EMPTY_MAPPING };

  for (const field of FIELD_DEFINITIONS) {
    const match = headers.find((header) =>
      field.aliases.includes(normalizeHeader(header)),
    );

    if (match) {
      mapping[field.key] = match;
    }
  }

  return mapping;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }

  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }

  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function PreviewTable({
  uploadResult,
  mapping,
  showMappings,
}: {
  uploadResult: UploadResult;
  mapping: ColumnMapping;
  showMappings: boolean;
}) {
  const previewRows = uploadResult.rows.slice(0, 20);
  const mappedFields = new Map(
    FIELD_DEFINITIONS.map((field) => [mapping[field.key], field.label]),
  );

  return (
    <div>
      <div className="overflow-x-auto rounded-xl border border-slate-700">
        <table className="w-full min-w-[720px] border-collapse text-left text-sm">
          <thead className="bg-slate-800 text-slate-200">
            <tr>
              {uploadResult.headers.map((header) => (
                <th key={header} scope="col" className="border-b border-slate-700 px-4 py-3">
                  <span className="font-semibold">{header}</span>
                  {showMappings && mappedFields.get(header) && (
                    <span className="mt-1 block text-xs font-normal text-cyan-300">
                      Mapped to {mappedFields.get(header)}
                    </span>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {previewRows.map((row, rowIndex) => (
              <tr key={rowIndex} className="border-b border-slate-800 last:border-0">
                {uploadResult.headers.map((header) => (
                  <td key={header} className="px-4 py-3 text-slate-300">
                    {row[header] === "" || row[header] === undefined ? (
                      <span aria-label="Empty cell" className="text-slate-500">
                        —
                      </span>
                    ) : (
                      row[header]
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {uploadResult.totalRows > previewRows.length && (
        <p className="mt-3 text-sm text-slate-400">
          Showing the first 20 of {uploadResult.totalRows} rows.
        </p>
      )}
    </div>
  );
}

export default function CsvUpload() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadResult, setUploadResult] = useState<UploadResult | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping>(EMPTY_MAPPING);
  const [validationResult, setValidationResult] =
    useState<ValidationResponse | null>(null);
  const [validationFilter, setValidationFilter] = useState<
    "all" | "valid" | "invalid" | "duplicates"
  >("all");
  const [activeStep, setActiveStep] = useState<WorkflowStep>("upload");
  const [isUploading, setIsUploading] = useState(false);
  const [isValidating, setIsValidating] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [isImportConfirming, setIsImportConfirming] = useState(false);
  const [importSummary, setImportSummary] =
    useState<ImportSummary | null>(null);
  const [importError, setImportError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");

  const missingRequiredFields = FIELD_DEFINITIONS.filter(
    (field) => field.required && !mapping[field.key],
  );

  useEffect(() => {
    if (!uploadResult) {
      return;
    }

    let cancelled = false;

    fetch("/api/imports/validate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        rows: uploadResult.rows,
        mapping,
        headers: uploadResult.headers,
      }),
    })
      .then(async (response) => {
        const data = (await response.json()) as ValidationResponse | ApiError;

        if (!response.ok) {
          const apiError = data as ApiError;
          throw new Error(
            apiError.error?.message ?? "The records could not be validated.",
          );
        }

        if (!cancelled) {
          setValidationResult(data as ValidationResponse);
          setErrorMessage("");
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setErrorMessage(
            error instanceof Error
              ? error.message
              : "The records could not be validated.",
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsValidating(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [uploadResult, mapping]);

  function chooseFile(file?: File) {
    setSuccessMessage("");
    setErrorMessage("");

    if (!file) {
      return;
    }

    if (file.name.toLowerCase().endsWith(".csv") === false) {
      setSelectedFile(null);
      setErrorMessage("Only .csv files are accepted.");
      return;
    }

    setSelectedFile(file);
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    chooseFile(event.target.files?.[0]);
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    chooseFile(event.dataTransfer.files?.[0]);
  }

  function resetUpload() {
    setSelectedFile(null);
    setUploadResult(null);
    setMapping(EMPTY_MAPPING);
    setValidationResult(null);
    setValidationFilter("all");
    setIsValidating(false);
    setIsImporting(false);
    setIsImportConfirming(false);
    setImportSummary(null);
    setImportError("");
    setActiveStep("upload");
    setSuccessMessage("");
    setErrorMessage("");

    if (inputRef.current) {
      inputRef.current.value = "";
    }
  }

  function updateMapping(field: ContactField, header: string) {
    const isAlreadyMapped = Object.entries(mapping).some(
      ([key, currentHeader]) =>
        key !== field && currentHeader === header && header !== "",
    );

    if (isAlreadyMapped) {
      return;
    }

    setValidationResult(null);
    setIsValidating(true);
    setIsImportConfirming(false);
    setImportSummary(null);
    setImportError("");
    setMapping((current) => {
      return {
        ...current,
        [field]: header,
      };
    });
  }

  async function uploadFile() {
    if (!selectedFile) {
      setErrorMessage("Select a CSV file before uploading.");
      return;
    }

    setIsUploading(true);
    setSuccessMessage("");
    setErrorMessage("");

    const formData = new FormData();
    formData.append("file", selectedFile);

    try {
      const response = await fetch("/api/imports/upload", {
        method: "POST",
        body: formData,
      });
      const responseData = (await response.json()) as UploadResult | ApiError;

      if (!response.ok) {
        const apiError = responseData as ApiError;
        setErrorMessage(
          apiError.error?.message ?? "The CSV file could not be uploaded.",
        );
        return;
      }

      const result = responseData as UploadResult;
      setUploadResult(result);
      setMapping(suggestColumnMappings(result.headers));
      setValidationResult(null);
      setIsValidating(true);
      setIsImportConfirming(false);
      setImportSummary(null);
      setImportError("");
      setActiveStep("preview");
      setSuccessMessage(
        `${result.originalFilename} parsed successfully with ${result.totalRows} row${result.totalRows === 1 ? "" : "s"}.`,
      );
    } catch {
      setErrorMessage("The CSV file could not be uploaded. Please try again.");
    } finally {
      setIsUploading(false);
    }
  }

  function goToStep(step: WorkflowStep) {
    if (
      isImporting ||
      (step !== "upload" && !uploadResult) ||
      (step === "import" &&
        (!validationResult || validationResult.summary.valid === 0))
    ) {
      return;
    }

    setActiveStep(step);
  }

  async function importContacts() {
    if (
      !uploadResult ||
      isImporting ||
      importSummary?.failed === 0
    ) {
      return;
    }

    setIsImporting(true);
    setImportError("");

    try {
      const response = await fetch("/api/imports/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rows: uploadResult.rows,
          mapping,
          headers: uploadResult.headers,
        }),
      });
      const responseData = (await response.json()) as
        | ImportResponse
        | ApiError;

      if (!response.ok) {
        const apiError = responseData as ApiError;
        setImportSummary(apiError.summary ?? null);
        setImportError(
          apiError.error?.message ?? "The contacts could not be imported.",
        );
        setIsImportConfirming(true);
        return;
      }

      setImportSummary((responseData as ImportResponse).summary);
      setIsImportConfirming(false);
    } catch {
      setImportError("The contacts could not be imported. Please try again.");
      setIsImportConfirming(true);
    } finally {
      setIsImporting(false);
    }
  }

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl shadow-slate-300/40 dark:border-slate-800 dark:bg-slate-900 dark:shadow-black/30">
      <nav aria-label="CSV import steps" className="mb-8 grid grid-cols-2 gap-2 sm:grid-cols-5">
        {(["upload", "preview", "mapping", "validation", "import"] as WorkflowStep[]).map(
          (step, index) => (
          <button
            key={step}
            type="button"
            disabled={
              isImporting ||
              (step !== "upload" && !uploadResult) ||
              (step === "import" &&
                (!validationResult || validationResult.summary.valid === 0))
            }
            className={`rounded-lg px-3 py-2 text-sm font-semibold capitalize transition ${
              activeStep === step
                ? "bg-cyan-500 text-slate-950"
                : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
            } disabled:cursor-not-allowed disabled:opacity-50`}
            onClick={() => goToStep(step)}
          >
            {index + 1}. {step}
          </button>
          ),
        )}
      </nav>

      {activeStep === "upload" && (
        <div>
          <div className="mb-6">
            <h2 className="text-2xl font-semibold text-slate-950 dark:text-white">
              Upload a CSV file
            </h2>
            <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
              Choose a .csv file up to 5 MB. The file is parsed but not saved.
            </p>
          </div>

          <div
            className="rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 p-8 text-center transition hover:border-cyan-500 dark:border-slate-700 dark:bg-slate-950/60"
            onDragOver={(event) => event.preventDefault()}
            onDrop={handleDrop}
          >
            <p className="font-medium text-slate-700 dark:text-slate-200">
              Drag and drop your CSV here
            </p>
            <p className="mt-1 text-sm text-slate-500">or</p>
            <button
              type="button"
              disabled={isImporting}
              className="mt-4 rounded-lg bg-cyan-500 px-4 py-2 font-semibold text-slate-950 transition hover:bg-cyan-400"
              onClick={() => inputRef.current?.click()}
            >
              Choose CSV file
            </button>
            <input
              ref={inputRef}
              aria-label="Select CSV file"
              className="sr-only"
              type="file"
              accept=".csv,text/csv"
              onChange={handleFileChange}
            />
          </div>

          {selectedFile && (
            <div className="mt-5 flex items-center justify-between rounded-xl border border-slate-200 bg-slate-100 p-4 dark:border-slate-700 dark:bg-slate-800/60">
              <div className="min-w-0">
                <p className="truncate font-medium text-slate-900 dark:text-slate-100">
                  {selectedFile.name}
                </p>
                <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                  {formatFileSize(selectedFile.size)}
                </p>
              </div>
              <button
                type="button"
                disabled={isImporting}
                className="ml-4 text-sm font-semibold text-rose-600 hover:text-rose-500 dark:text-rose-300"
                onClick={resetUpload}
              >
                Remove
              </button>
            </div>
          )}

          <button
            type="button"
            disabled={!selectedFile || isUploading}
            className="mt-5 w-full rounded-lg bg-slate-950 px-4 py-3 font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-500 dark:bg-white dark:text-slate-950 dark:hover:bg-cyan-100 dark:disabled:bg-slate-700 dark:disabled:text-slate-400"
            onClick={uploadFile}
          >
            {isUploading ? "Parsing CSV..." : "Upload and parse"}
          </button>
        </div>
      )}

      {uploadResult && activeStep !== "upload" && (
        <div>
          <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="text-2xl font-semibold text-slate-950 dark:text-white">
                {activeStep === "preview"
                  ? "Preview parsed data"
                  : activeStep === "mapping"
                    ? "Map CSV columns"
                    : activeStep === "validation"
                      ? "Validate records"
                      : "Import contacts"}
              </h2>
              <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
                {uploadResult.originalFilename} · {formatFileSize(uploadResult.fileSize)}
              </p>
            </div>
            <button
              type="button"
              disabled={isImporting}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              onClick={resetUpload}
            >
              Remove and upload another
            </button>
          </div>

          <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div className="rounded-lg bg-slate-100 p-3 dark:bg-slate-800">
              <p className="text-xs uppercase tracking-wide text-slate-500">Rows</p>
              <p className="mt-1 text-xl font-semibold text-slate-900 dark:text-white">
                {uploadResult.totalRows}
              </p>
            </div>
            <div className="rounded-lg bg-slate-100 p-3 dark:bg-slate-800">
              <p className="text-xs uppercase tracking-wide text-slate-500">Columns</p>
              <p className="mt-1 text-xl font-semibold text-slate-900 dark:text-white">
                {uploadResult.headers.length}
              </p>
            </div>
          </div>

          {activeStep === "preview" && (
            <div>
              <PreviewTable
                uploadResult={uploadResult}
                mapping={mapping}
                showMappings={false}
              />
              <button
                type="button"
                className="mt-6 w-full rounded-lg bg-cyan-500 px-4 py-3 font-semibold text-slate-950 hover:bg-cyan-400"
                onClick={() => goToStep("mapping")}
              >
                Continue to column mapping
              </button>
            </div>
          )}

          {activeStep === "mapping" && (
            <div>
              <div className="grid gap-4 sm:grid-cols-2">
                {FIELD_DEFINITIONS.map((field) => {
                  const mappedHeaders = Object.entries(mapping)
                    .filter(([key, header]) => key !== field.key && header)
                    .map(([, header]) => header);

                  return (
                    <label key={field.key} className="text-sm font-medium text-slate-700 dark:text-slate-200">
                      {field.label}
                      {field.required && <span className="ml-1 text-rose-500">*</span>}
                      <select
                        aria-label={field.label}
                        value={mapping[field.key]}
                        className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                        onChange={(event) => updateMapping(field.key, event.target.value)}
                      >
                        <option value="">
                          {field.required ? "Select a CSV column" : "Unmapped"}
                        </option>
                        {uploadResult.headers.map((header) => (
                          <option
                            key={header}
                            value={header}
                            disabled={
                              mappedHeaders.includes(header) &&
                              mapping[field.key] !== header
                            }
                          >
                            {header}
                          </option>
                        ))}
                      </select>
                    </label>
                  );
                })}
              </div>

              {missingRequiredFields.length > 0 && (
                <p role="alert" className="mt-5 rounded-lg bg-rose-100 px-4 py-3 text-sm text-rose-700 dark:bg-rose-950 dark:text-rose-300">
                  Required mappings missing:{" "}
                  {missingRequiredFields.map((field) => field.label).join(", ")}.
                </p>
              )}

              <div className="mt-6">
                <h3 className="mb-3 text-lg font-semibold text-slate-950 dark:text-white">
                  Mapped preview
                </h3>
                <PreviewTable
                  uploadResult={uploadResult}
                  mapping={mapping}
                  showMappings
                />
              </div>

              <button
                type="button"
                disabled={isValidating || missingRequiredFields.length > 0}
                className="mt-6 w-full rounded-lg bg-cyan-500 px-4 py-3 font-semibold text-slate-950 hover:bg-cyan-400 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-500"
                onClick={() => goToStep("validation")}
              >
                {isValidating ? "Validating..." : "Validate records"}
              </button>

              <button
                type="button"
                className="mt-6 rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                onClick={() => goToStep("preview")}
              >
                Back to preview
              </button>
            </div>
          )}

          {activeStep === "import" && (
            <div>
              <h3 className="text-lg font-semibold text-slate-950 dark:text-white">
                Confirm contact import
              </h3>
              <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
                Only backend-valid rows will be imported. Invalid and duplicate
                rows will be skipped.
              </p>

              {validationResult && (
                <div className="mt-5 grid grid-cols-3 gap-3">
                  <div className="rounded-lg bg-emerald-100 p-3 dark:bg-emerald-950">
                    <p className="text-xs uppercase tracking-wide text-emerald-700 dark:text-emerald-300">
                      Eligible
                    </p>
                    <p className="mt-1 text-xl font-semibold text-emerald-900 dark:text-emerald-100">
                      {validationResult.summary.valid}
                    </p>
                  </div>
                  <div className="rounded-lg bg-rose-100 p-3 dark:bg-rose-950">
                    <p className="text-xs uppercase tracking-wide text-rose-700 dark:text-rose-300">
                      Invalid
                    </p>
                    <p className="mt-1 text-xl font-semibold text-rose-900 dark:text-rose-100">
                      {validationResult.summary.invalid}
                    </p>
                  </div>
                  <div className="rounded-lg bg-amber-100 p-3 dark:bg-amber-950">
                    <p className="text-xs uppercase tracking-wide text-amber-700 dark:text-amber-300">
                      Duplicate
                    </p>
                    <p className="mt-1 text-xl font-semibold text-amber-900 dark:text-amber-100">
                      {validationResult.summary.duplicates}
                    </p>
                  </div>
                </div>
              )}

              {importSummary && (
                <div className="mt-6 rounded-xl border border-slate-200 bg-slate-50 p-5 dark:border-slate-700 dark:bg-slate-950">
                  <h4 className="font-semibold text-slate-950 dark:text-white">
                    Import summary
                  </h4>
                  <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {[
                      [
                        "Successfully imported",
                        importSummary.successfullyImported,
                      ],
                      ["Skipped invalid", importSummary.skippedInvalid],
                      [
                        "Skipped duplicates",
                        importSummary.skippedDuplicates,
                      ],
                      ["Failed", importSummary.failed],
                    ].map(([label, count]) => (
                      <div key={label} className="rounded-lg bg-white p-3 dark:bg-slate-900">
                        <p className="text-xs uppercase tracking-wide text-slate-500">
                          {label}
                        </p>
                        <p className="mt-1 text-xl font-semibold text-slate-900 dark:text-white">
                          {count}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {importError && (
                <p role="alert" className="mt-5 rounded-lg bg-rose-100 px-4 py-3 text-sm text-rose-700 dark:bg-rose-950 dark:text-rose-300">
                  {importError}
                </p>
              )}

              {!importSummary && !isImportConfirming && (
                <button
                  type="button"
                  disabled={
                    isImporting ||
                    isValidating ||
                    !validationResult ||
                    validationResult.summary.valid === 0
                  }
                  className="mt-6 w-full rounded-lg bg-cyan-500 px-4 py-3 font-semibold text-slate-950 hover:bg-cyan-400 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-500"
                  onClick={() => setIsImportConfirming(true)}
                >
                  Import eligible contacts
                </button>
              )}

              {isImportConfirming && (
                <div className="mt-6 rounded-xl border border-cyan-300 bg-cyan-50 p-5 dark:border-cyan-800 dark:bg-cyan-950/40">
                  <p className="font-medium text-slate-900 dark:text-white">
                    Import {validationResult?.summary.valid ?? 0} eligible
                    contact{validationResult?.summary.valid === 1 ? "" : "s"}?
                  </p>
                  <div className="mt-4 flex flex-wrap gap-3">
                    <button
                      type="button"
                      disabled={isImporting}
                      className="rounded-lg bg-cyan-500 px-4 py-2 font-semibold text-slate-950 hover:bg-cyan-400 disabled:cursor-not-allowed disabled:opacity-60"
                      onClick={importContacts}
                    >
                      {isImporting ? "Importing..." : "Confirm import"}
                    </button>
                    <button
                      type="button"
                      disabled={isImporting}
                      className="rounded-lg border border-slate-300 px-4 py-2 font-semibold text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                      onClick={() => setIsImportConfirming(false)}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              {importSummary?.failed === 0 && (
                <p role="status" className="mt-5 rounded-lg bg-emerald-100 px-4 py-3 text-sm text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                  Import completed.
                </p>
              )}

              <button
                type="button"
                disabled={isImporting}
                className="mt-6 rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                onClick={() => goToStep("validation")}
              >
                Back to validation
              </button>
            </div>
          )}

          {activeStep === "validation" && (
            <div>
              <h3 className="text-lg font-semibold text-slate-950 dark:text-white">
                Validation summary
              </h3>

              {isValidating && (
                <p role="status" className="mt-4 text-sm text-slate-500">
                  Revalidating records...
                </p>
              )}

              {validationResult && (
                <div>
                  <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {[
                      ["all", "All", validationResult.summary.total],
                      ["valid", "Valid", validationResult.summary.valid],
                      ["invalid", "Invalid", validationResult.summary.invalid],
                      [
                        "duplicates",
                        "Duplicates",
                        validationResult.summary.duplicates,
                      ],
                    ].map(([filter, label, count]) => (
                      <button
                        key={filter}
                        type="button"
                        data-testid={`${filter}-count`}
                        className={`rounded-lg p-3 text-left ${
                          validationFilter === filter
                            ? "bg-cyan-500 text-slate-950"
                            : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200"
                        }`}
                        onClick={() =>
                          setValidationFilter(
                            filter as
                              | "all"
                              | "valid"
                              | "invalid"
                              | "duplicates",
                          )
                        }
                      >
                        <span className="block text-xs uppercase tracking-wide">
                          {label}
                        </span>
                        <span className="mt-1 block text-xl font-semibold">
                          {count}
                        </span>
                      </button>
                    ))}
                  </div>

                  <div className="mt-6 space-y-3">
                    {validationResult.rows
                      .filter((row) => {
                        if (validationFilter === "valid") {
                          return row.status === "valid";
                        }
                        if (validationFilter === "invalid") {
                          return row.status === "invalid";
                        }
                        if (validationFilter === "duplicates") {
                          return row.duplicateWarnings.length > 0;
                        }
                        return true;
                      })
                      .map((row) => (
                        <details
                          key={row.rowNumber}
                          className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-950"
                        >
                          <summary className="cursor-pointer font-semibold text-slate-900 dark:text-white">
                            Row {row.rowNumber} ·{" "}
                            {row.mappedContact.firstName ||
                              "Missing first name"}{" "}
                            {row.mappedContact.lastName}
                            <span
                              className={`ml-3 rounded-full px-2 py-1 text-xs ${
                                row.status === "valid"
                                  ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
                                  : row.status === "invalid"
                                    ? "bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300"
                                    : "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300"
                              }`}
                            >
                              {row.status}
                            </span>
                          </summary>
                          <div className="mt-4 space-y-2 text-sm">
                            {row.errors.map((error) => (
                              <p
                                key={error.field}
                                role="alert"
                                className="text-rose-600 dark:text-rose-300"
                              >
                                Error: {error.message}
                              </p>
                            ))}
                            {row.duplicateWarnings.map((warning, index) => (
                              <p
                                key={`${warning.field}-${index}`}
                                className="text-amber-700 dark:text-amber-300"
                              >
                                Warning: {warning.message}
                              </p>
                            ))}
                            {row.errors.length === 0 &&
                              row.duplicateWarnings.length === 0 && (
                                <p className="text-emerald-700 dark:text-emerald-300">
                                  No problems found.
                                </p>
                              )}
                          </div>
                        </details>
                      ))}
                  </div>
                </div>
              )}

              <button
                type="button"
                disabled={
                  isValidating ||
                  !validationResult ||
                  validationResult.summary.valid === 0
                }
                className="mt-6 w-full rounded-lg bg-cyan-500 px-4 py-3 font-semibold text-slate-950 hover:bg-cyan-400 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-500"
                onClick={() => goToStep("import")}
              >
                Continue to import
              </button>

              <button
                type="button"
                className="mt-6 rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                onClick={() => goToStep("mapping")}
              >
                Back to column mapping
              </button>
            </div>
          )}
        </div>
      )}

      {successMessage && (
        <p role="status" className="mt-5 rounded-lg bg-emerald-100 px-4 py-3 text-sm text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
          {successMessage}
        </p>
      )}

      {errorMessage && (
        <p role="alert" className="mt-5 rounded-lg bg-rose-100 px-4 py-3 text-sm text-rose-700 dark:bg-rose-950 dark:text-rose-300">
          {errorMessage}
        </p>
      )}
    </section>
  );
}
