import Link from "next/link";

export default function NotFound() {
  return (
    <div className="grid flex-1 place-items-center bg-paper px-4 py-24">
      <div className="max-w-md border-2 border-ink-950 bg-surface p-8 text-center">
        <p className="font-mono text-sm font-bold uppercase tracking-widest text-brand-600">404</p>
        <h1 className="mt-2 font-display text-3xl font-bold text-ink-900">Page not found</h1>
        <p className="mt-2 text-sm leading-relaxed text-ink-500">
          That page does not exist. Head back home or start a top-up.
        </p>
        <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:justify-center">
          <Link
            href="/buy"
            className="btn-cta inline-flex justify-center border-2 border-ink-950 bg-night px-6 py-3 text-sm font-bold text-white transition-colors hover:bg-ink-800"
          >
            Buy a top-up
          </Link>
          <Link
            href="/"
            className="inline-flex justify-center border-2 border-ink-950 bg-surface px-6 py-3 text-sm font-bold text-ink-950 transition-colors hover:bg-ink-100"
          >
            Back home
          </Link>
        </div>
      </div>
    </div>
  );
}
