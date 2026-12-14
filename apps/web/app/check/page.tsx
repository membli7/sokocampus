import { Wordmark } from "@soko/ui";
import Check from "../check";
export default function Page() {
  return (
    <main className="mx-auto max-w-xl px-4 py-12 sm:px-8">
      <Wordmark />
      <section className="mt-8 rounded-2xl border border-black/10 bg-white p-6 sm:p-8">
        <h1 className="text-[32px] font-semibold tracking-tight">Connection check</h1>
        <p className="mt-2 text-[var(--secondary)]">
          Check that the campus app can reach its API and database.
        </p>
        <Check />
      </section>
      <a className="mt-4" href="/">
        Back to Campus market
      </a>
    </main>
  );
}
