import Link from 'next/link';

export default function Page() {
  return (
    <main className="mx-auto max-w-3xl space-y-6 px-6 py-16 leading-7 text-[#57534E] [&_h2]:text-xl [&_h2]:text-[#111111]">
      <Link href="/" className="underline text-[#111111]">HackMate</Link>
      <h1 className="text-4xl font-semibold text-[#111111]">Privacy</h1>
      <h2>Event records</h2>
      <p>Organizers import names, contact details and project information. HackMate stores event records, scores, staff notes, uploaded recordings and certificate templates to operate judging and deliver results.</p>
      <h2>Who can see the data?</h2>
      <p>Organizers manage their event. Authorized staff can access event information. Team credentials open the team’s private results. Anyone with a certificate verification link can see the recipient, team, event and event date. Generating feedback can send project details, recordings and evaluation evidence to configured AI providers for transcription and analysis.</p>
      <h2>On your device</h2>
      <p>Your browser stores sign-in information and may store offline judging data. Sync pending work before signing out or clearing browser storage. Contact the event organizer for corrections, deletion requests or questions about retention.</p>
    </main>
  );
}
