import { ExternalLink } from 'lucide-react';
import { teamMetadata, type TeamMetadata } from '@hackmate/shared/teamMetadata';

export default function TeamDetails({ team }: { team: TeamMetadata }) {
  const details = teamMetadata(team);
  if (!Object.keys(details).length) return null;

  return (
    <div className="mt-2 space-y-1.5 break-words text-xs text-muted">
      {(details.projectTitle || details.track) && (
        <div className="flex flex-wrap items-center gap-2">
          {details.projectTitle && <span className="font-semibold text-secondary">{details.projectTitle}</span>}
          {details.track && <span className="rounded bg-raised px-2 py-0.5 text-secondary">{details.track}</span>}
        </div>
      )}
      {details.problemStatement && (
        <p className="whitespace-pre-line"><strong className="text-secondary">Problem Statement</strong> {details.problemStatement}</p>
      )}
      {details.leaderName && <p>Lead: {details.leaderName}</p>}
      {details.members && <p>Members: {details.members.join(', ')}</p>}
      {(details.githubUrl || details.liveUrl) && (
        <div className="flex flex-wrap gap-3">
          {details.githubUrl && (
            <a href={details.githubUrl} target="_blank" rel="noreferrer" className="relative z-10 inline-flex items-center gap-1 text-secondary hover:underline">
              GitHub <ExternalLink size={12} />
            </a>
          )}
          {details.liveUrl && (
            <a href={details.liveUrl} target="_blank" rel="noreferrer" className="relative z-10 inline-flex items-center gap-1 text-secondary hover:underline">
              Live Demo <ExternalLink size={12} />
            </a>
          )}
        </div>
      )}
    </div>
  );
}
