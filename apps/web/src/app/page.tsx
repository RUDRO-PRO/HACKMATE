import Link from 'next/link';
import { ArrowUpRight, LayoutDashboard, ShieldCheck, Trophy } from 'lucide-react';

export default function Gateway() {
  return <main className="relative isolate flex min-h-screen flex-col overflow-hidden bg-surface px-6 py-8 sm:px-12">
    <div aria-hidden="true" className="pointer-events-none absolute -right-40 -top-64 -z-10 h-[640px] w-[640px] rounded-full bg-amber/10 blur-[120px]" />
    <header className="mx-auto flex w-full max-w-6xl items-center justify-between border-b border-outline pb-6"><span className="font-mono text-lg font-bold tracking-[.2em] text-amber">HACKMATE</span><span className="pill text-muted"><ShieldCheck size={14} className="text-emerald" />Private by design</span></header>
    <section className="mx-auto my-auto w-full max-w-6xl py-16 sm:py-24">
      <p className="font-mono text-xs uppercase tracking-[.25em] text-amber">Build. Judge. Improve.</p>
      <h1 className="mt-6 max-w-3xl text-5xl font-bold leading-[1.08] tracking-tight sm:text-7xl">Great projects deserve <span className="text-amber">great feedback.</span></h1>
      <p className="mt-6 max-w-xl text-base leading-7 text-muted">Your hackathon, from the first table scan to the final scorecard. Choose your workspace to get started.</p>
      <div className="mt-12 grid gap-5 md:grid-cols-2">
        <Link href="/login" className="group panel p-7 transition-colors hover:border-amber/60 sm:p-9"><div className="flex items-center justify-between"><LayoutDashboard className="text-amber" size={28} /><ArrowUpRight className="text-muted transition-transform group-hover:-translate-y-1 group-hover:translate-x-1 group-hover:text-amber" /></div><p className="mt-8 font-mono text-xs uppercase tracking-widest text-muted">01 / Organizers</p><h2 className="mt-3 text-2xl font-bold">Run the event.</h2><p className="mt-3 max-w-md text-sm leading-6 text-muted">Build your rubric, welcome teams and judges, and publish the results from one console.</p><span className="mt-7 inline-flex items-center gap-2 font-semibold text-amber">Organizer Login <ArrowUpRight size={17} /></span></Link>
        <Link href="/team/login" className="group panel p-7 transition-colors hover:border-emerald/60 sm:p-9"><div className="flex items-center justify-between"><Trophy className="text-emerald" size={28} /><ArrowUpRight className="text-muted transition-transform group-hover:-translate-y-1 group-hover:translate-x-1 group-hover:text-emerald" /></div><p className="mt-8 font-mono text-xs uppercase tracking-widest text-muted">02 / Teams</p><h2 className="mt-3 text-2xl font-bold">See your impact.</h2><p className="mt-3 max-w-md text-sm leading-6 text-muted">Unlock your private scorecard, explore anonymous feedback, and share your achievement.</p><span className="mt-7 inline-flex items-center gap-2 font-semibold text-emerald">Team Scorecard Login <ArrowUpRight size={17} /></span></Link>
      </div>
    </section>
    <footer className="mx-auto flex w-full max-w-6xl flex-wrap justify-between gap-3 border-t border-outline pt-6 text-xs text-muted"><span>Made for the next thing you build.</span><span className="font-mono">HACKMATE / HACKATHON WORKSPACE</span></footer>
  </main>;
}
