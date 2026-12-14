import { useState } from "react";
import CsvUpload from "./components/CsvUpload";

export default function App() {
  const [isDark, setIsDark] = useState(true);

  return (
    <main
      className={`${isDark ? "dark" : ""} min-h-screen bg-white text-slate-900 dark:bg-slate-950 dark:text-slate-100`}
    >
      <section className="mx-auto flex min-h-screen max-w-6xl items-center px-6 py-12">
        <div className="w-full">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="mb-3 text-sm font-semibold uppercase tracking-widest text-cyan-600 dark:text-cyan-400">
                Stage 3
              </p>
              <h1 className="text-4xl font-bold sm:text-5xl">
                CSV Data Import System
              </h1>
              <p className="mt-5 max-w-2xl text-lg text-slate-600 dark:text-slate-300">
                Upload, preview, and map CSV columns to contact fields.
              </p>
            </div>
            <button
              type="button"
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              onClick={() => setIsDark((current) => !current)}
            >
              {isDark ? "Light mode" : "Dark mode"}
            </button>
          </div>
          <div className="mt-10">
            <CsvUpload />
          </div>
        </div>
      </section>
    </main>
  );
}
