import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../app.js";

describe("POST /api/imports/upload", () => {
  it("returns parsed CSV headers and rows", async () => {
    const response = await request(createApp())
      .post("/api/imports/upload")
      .attach("file", Buffer.from("firstName,lastName,email\nAlice,Smith,a@example.com"), {
        filename: "contacts.csv",
        contentType: "text/csv",
      });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      originalFilename: "contacts.csv",
      fileSize: 50,
      headers: ["firstName", "lastName", "email"],
      totalRows: 1,
      rows: [
        {
          firstName: "Alice",
          lastName: "Smith",
          email: "a@example.com",
        },
      ],
    });
  });

  it("rejects a missing file", async () => {
    const response = await request(createApp()).post("/api/imports/upload");

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("FILE_REQUIRED");
  });

  it("rejects a non-CSV file", async () => {
    const response = await request(createApp())
      .post("/api/imports/upload")
      .attach("file", Buffer.from("firstName,lastName"), {
        filename: "contacts.txt",
        contentType: "text/plain",
      });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("INVALID_FILE_TYPE");
  });

  it("rejects an empty CSV", async () => {
    const response = await request(createApp())
      .post("/api/imports/upload")
      .attach("file", Buffer.from(""), {
        filename: "empty.csv",
        contentType: "text/csv",
      });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("INVALID_CSV");
  });

  it("rejects CSV files with missing headers", async () => {
    const response = await request(createApp())
      .post("/api/imports/upload")
      .attach("file", Buffer.from("firstName,,email\nAlice,Smith,a@example.com"), {
        filename: "missing-header.csv",
        contentType: "text/csv",
      });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("INVALID_CSV");
  });

  it("rejects malformed CSV", async () => {
    const response = await request(createApp())
      .post("/api/imports/upload")
      .attach("file", Buffer.from('firstName,lastName\n"Alice,Smith'), {
        filename: "malformed.csv",
        contentType: "text/csv",
      });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("INVALID_CSV");
  });

  it("rejects files larger than 5 MB", async () => {
    const response = await request(createApp())
      .post("/api/imports/upload")
      .attach("file", Buffer.alloc(5 * 1024 * 1024 + 1, "a"), {
        filename: "large.csv",
        contentType: "text/csv",
      });

    expect(response.status).toBe(413);
    expect(response.body.error.code).toBe("FILE_TOO_LARGE");
  });
});
