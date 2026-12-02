import Link from 'next/link';
import { ArrowUpRight, ClipboardCheck, LayoutDashboard, ShieldCheck, Trophy } from 'lucide-react';

export default function Gateway() {
  return (
    <main className="relative isolate flex min-h-screen flex-col overflow-hidden bg-surface px-6 py-8 sm:px-12">
      <div aria-hidden="true" className="pointer-events-none absolute -right-40 -top-64 -z-10 h-[640px] w-[640px] rounded-full bg-amber/10 blur-[130px]" />
      <div aria-hidden="true" className="pointer-events-none absolute -bottom-56 -left-32 -z-10 h-[520px] w-[520px] rounded-full bg-emerald/10 blur-[130px]" />

      <header className="mx-auto flex w-full max-w-6xl items-center justify-between border-b border-outline pb-6">
        <span className="font-mono text-lg font-bold tracking-[.2em] text-amber">HACKMATE</span>
        <span className="pill text-muted">
          <ShieldCheck size={14} className="text-emerald" />
          Obsidian Judge 2.0
        </span>
      </header>

      <section className="mx-auto my-auto w-full max-w-6xl py-14 sm:py-20">
        <p className="font-mono text-xs uppercase tracking-[.25em] text-amber">Build. Mentor. Judge. Publish.</p>
        <h1 className="mt-6 max-w-3xl text-5xl font-bold leading-[1.08] tracking-tight sm:text-7xl">
          Great projects deserve <span className="text-amber">great feedback.</span>
        </h1>
        <p className="mt-6 max-w-2xl text-base leading-7 text-muted">
          One unified workspace for multi-round hackathons—from flexible room &amp; table QR check-ins to live normalized leaderboards and private team scorecards.
        </p>

        <div className="mt-12 grid gap-5 md:grid-cols-3">
          <Link href="/login" className="group panel flex flex-col justify-between p-7 transition-colors hover:border-amber/60 sm:p-8">
            <div>
              <div className="flex items-center justify-between">
                <LayoutDashboard className="text-amber" size={28} />
                <ArrowUpRight className="text-muted transition-transform group-hover:-translate-y-1 group-hover:translate-x-1 group-hover:text-amber" />
              </div>
              <p className="mt-8 font-mono text-xs uppercase tracking-widest text-muted">01 / Organizers</p>
              <h2 className="mt-3 text-2xl font-bold">Organizer Console</h2>
              <p className="mt-3 text-sm leading-6 text-muted">
                Configure weighted rounds, map CSV rosters to rooms &amp; tables, invite judges &amp; mentors, and publish results.
              </p>
            </div>
            <span className="mt-7 inline-flex items-center gap-2 font-semibold text-amber">
              Enter Organizer Console <ArrowUpRight size={17} />
            </span>
          </Link>

          <Link href="/judge/login" className="group panel flex flex-col justify-between p-7 transition-colors hover:border-sky-400/60 sm:p-8">
            <div>
              <div className="flex items-center justify-between">
                <ClipboardCheck className="text-sky-400" size={28} />
                <ArrowUpRight className="text-muted transition-transform group-hover:-translate-y-1 group-hover:translate-x-1 group-hover:text-sky-400" />
              </div>
              <p className="mt-8 font-mono text-xs uppercase tracking-widest text-muted">02 / Judges &amp; Mentors</p>
              <h2 className="mt-3 text-2xl font-bold">Judge &amp; Mentor Portal</h2>
              <p className="mt-3 text-sm leading-6 text-muted">
                Sign in with just your email and 6-character PIN, scan table QRs in your browser, score criteria, or log mentor check-ins.
              </p>
            </div>
            <span className="mt-7 inline-flex items-center gap-2 font-semibold text-sky-400">
              Open Staff Workspace <ArrowUpRight size={17} />
            </span>
          </Link>

          <Link href="/team/login" className="group panel flex flex-col justify-between p-7 transition-colors hover:border-emerald/60 sm:p-8">
            <div>
              <div className="flex items-center justify-between">
                <Trophy className="text-emerald" size={28} />
                <ArrowUpRight className="text-muted transition-transform group-hover:-translate-y-1 group-hover:translate-x-1 group-hover:text-emerald" />
              </div>
              <p className="mt-8 font-mono text-xs uppercase tracking-widest text-muted">03 / Teams</p>
              <h2 className="mt-3 text-2xl font-bold">Team Scorecard Login</h2>
              <p className="mt-3 text-sm leading-6 text-muted">
                Unlock your private scorecard, explore anonymous winner gap comparisons, and export your verified certificate.
              </p>
            </div>
            <span className="mt-7 inline-flex items-center gap-2 font-semibold text-emerald">
              View Team Scorecard <ArrowUpRight size={17} />
            </span>
          </Link>
        </div>
      </section>

      <footer className="mx-auto flex w-full max-w-6xl flex-wrap justify-between gap-3 border-t border-outline pt-6 text-xs text-muted">
        <span>Built for high-velocity judging floors.</span>
        <span className="font-mono">HACKMATE / OBSIDIAN JUDGE</span>
      </footer>
    </main>
  );
}
