'use client';

export default function ErrorBoundary({ reset }: { reset: () => void }) {
  return (
    <main className="mx-auto max-w-xl px-4 py-16">
      <section className="panel space-y-4 p-6" role="alert">
        <h1 className="page-title">This page could not load</h1>
        <p className="text-secondary">
          Try loading the page again. If you just submitted a change, check its saved status before repeating it.
        </p>
        <button className="btn-primary" onClick={reset}>
          Try again
        </button>
        <a href="/" className="btn ml-2">
          Portal home
        </a>
      </section>
    </main>
  );
}
