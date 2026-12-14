# CSV Data Import System

A beginner-friendly full-stack portfolio project for importing contact records from CSV files into PostgreSQL.

## Stage 4

This stage adds backend contact validation, duplicate detection, and a frontend validation-results workflow. The Express endpoint parses CSV files without saving contacts or uploaded files to the database.

## Project structure

- `client/` - React, TypeScript, Vite, Tailwind CSS, and Vitest frontend
- `server/` - Express, TypeScript, Prisma, and Vitest backend
- `server/prisma/` - Prisma schema and migrations
- `server/src/services/csvParser.ts` - Strict CSV parsing
- `server/src/routes/imports.ts` - Temporary upload handling and parsing endpoint
- `client/src/components/CsvUpload.tsx` - Upload, preview, and mapping workflow
- `server/src/services/contactValidation.ts` - Contact validation and duplicate detection
- `server/src/routes/importValidation.ts` - Validation API endpoint

## Prerequisites

- Node.js 20 or newer
- npm 10 or newer
- PostgreSQL

## Install

```bash
npm install
```

## Environment

Copy the server environment example:

```bash
cp server/.env.example server/.env
```

Set `DATABASE_URL` to a PostgreSQL URL for the separate `csvdataimport` database. The example uses placeholders and must not contain real credentials.

## Database setup

```bash
npm run prisma:validate
npm run prisma:migrate
npm run prisma:generate
```

The migration creates the initial `Contact` table in the `csvdataimport` database.

## Development

```bash
npm run dev
```

- Frontend: `http://localhost:5173`
- Backend health endpoint: `http://localhost:3001/api/health`
- CSV upload endpoint: `POST http://localhost:3001/api/imports/upload`

The upload endpoint accepts multipart form data with a `file` field. Only `.csv` files up to 5 MB are accepted.

After a successful upload, the frontend previews up to 20 rows and lets the user map CSV headers to contact fields. Mapping state remains in the browser.

The `POST /api/imports/validate` endpoint validates mapped rows and checks normalized email and phone values for duplicates within the upload and against existing database contacts. It does not create or modify contacts.

## Verification

```bash
npm test
npm run build
```
