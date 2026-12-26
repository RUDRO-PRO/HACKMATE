import Link from 'next/link';

export default function Page() {
  return (
    <main className="mx-auto max-w-3xl space-y-6 px-6 py-16 leading-7 text-[#57534E] [&_h2]:text-xl [&_h2]:text-[#111111]">
      <Link href="/" className="underline text-[#111111]">HackMate</Link>
      <h1 className="text-4xl font-semibold text-[#111111]">Terms of use</h1>
      <h2>Using your event account</h2>
      <p>Use only the account or team credentials assigned to you. Keep PINs private and access only events you are authorized to manage or attend.</p>
      <h2>Running a hackathon</h2>
      <p>Organizers are responsible for permission to use participant data, recordings and certificate artwork. Set the scoring rules, review coverage and confirm outstanding submissions before publishing.</p>
      <h2>Feedback and corrections</h2>
      <p>AI summaries may contain mistakes. Refer disputes about marks, certificates and participation to your event organizer. Share only certificates you are entitled to use.</p>
    </main>
  );
}
