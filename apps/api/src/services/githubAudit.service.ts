import { z } from 'zod';
import type { TeamMetadata } from '../../../../packages/shared/src/teamMetadata.js';
import { publicResource, strictJson } from './aiFeedback.service.js';

export const auditSchema = z.object({
  commitHealth: z.string().max(2000), readmeScore: z.number().min(0).max(100),
  deploymentStatus: z.enum(['live', 'down', 'missing']), summary: z.array(z.string().max(2000)).max(20),
}).strict();
export type GithubAudit = z.infer<typeof auditSchema>;

export function parseGithubUrl(value: string): { owner: string; repo: string } | null {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.hostname.toLowerCase() !== 'github.com' || url.username || url.password || url.port) return null;
    const parts = url.pathname.replace(/\/$/, '').split('/').filter(Boolean);
    if (parts.length !== 2) return null;
    const owner = parts[0]!; const repo = parts[1]!.replace(/\.git$/, '');
    return /^[a-zA-Z0-9][a-zA-Z0-9-]{0,38}$/.test(owner) && /^[a-zA-Z0-9_.-]{1,100}$/.test(repo) && !['.', '..'].includes(repo) ? { owner, repo } : null;
  } catch { return null; }
}

async function github(path: string): Promise<Response> {
  return fetch(`https://api.github.com${path}`, { signal: AbortSignal.timeout(15_000), redirect: 'error', headers: {
    Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'Hackmate-Audit',
    ...(process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}),
  } });
}
const commitsSchema = z.array(z.object({ commit: z.object({ committer: z.object({ date: z.iso.datetime() }).nullable() }) }));

export async function auditGithub(team: TeamMetadata): Promise<{ audit: GithubAudit | null; warnings: string[] }> {
  const { githubUrl, liveUrl } = team;
  if (!githubUrl && !liveUrl) return { audit: null, warnings: [] };
  const warnings: string[] = [];
  let deploymentStatus: GithubAudit['deploymentStatus'] = liveUrl ? 'down' : 'missing';
  let deploymentHttpStatus: number | null = null;
  if (liveUrl) {
    try { const result = await publicResource(liveUrl, 'HEAD', 0); deploymentHttpStatus = result.status; if (result.status >= 200 && result.status < 400) deploymentStatus = 'live'; }
    catch { warnings.push('Deployment HEAD check failed or its address was blocked'); }
  }
  const repository = githubUrl ? parseGithubUrl(githubUrl) : null;
  let commitCount: number | null = null;
  let timestampSpreadHours: number | null = null;
  let readmeBytes: number | null = null;
  let primaryLanguages: string[] = [];
  if (repository) {
    try {
      const base = `/repos/${encodeURIComponent(repository.owner)}/${encodeURIComponent(repository.repo)}`;
      const [metadata, newest, readme, languages] = await Promise.all([
        github(base), github(`${base}/commits?per_page=1`), github(`${base}/readme`), github(`${base}/languages`),
      ]);
      if (!metadata.ok || (!newest.ok && newest.status !== 409) || (!readme.ok && readme.status !== 404) || !languages.ok) throw new Error('GitHub metadata unavailable');
      if (newest.status === 409) commitCount = 0;
      else {
        const first = commitsSchema.parse(await newest.json());
        const lastLink = (newest.headers.get('link') ?? '').split(',').find((part) => /rel="last"/.test(part));
        const href = lastLink?.match(/<([^>]+)>/)?.[1];
        commitCount = href ? Number(new URL(href).searchParams.get('page')) : first.length;
        if (!Number.isSafeInteger(commitCount) || commitCount < 0 || commitCount > 100_000_000) throw new Error('Invalid commit count');
        const last = commitCount > 1 ? await github(`${base}/commits?per_page=1&page=${commitCount}`) : null;
        if (last && !last.ok) throw new Error('Oldest commit unavailable');
        const oldest = last ? commitsSchema.parse(await last.json())[0] : first[0];
        const newestDate = first[0]?.commit.committer?.date; const oldestDate = oldest?.commit.committer?.date;
        if (newestDate && oldestDate) timestampSpreadHours = Math.abs(Date.parse(newestDate) - Date.parse(oldestDate)) / 3_600_000;
      }
      readmeBytes = readme.status === 404 ? 0 : z.object({ size: z.number().nonnegative() }).parse(await readme.json()).size;
      primaryLanguages = Object.entries(z.record(z.string(), z.number().nonnegative()).parse(await languages.json())).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name]) => name);
    } catch { warnings.push('GitHub metrics could not be fully retrieved; no missing metric should be treated as zero'); }
  } else if (githubUrl) warnings.push('Repository URL must identify an HTTPS github.com owner/repo');
  const singleCommitDump = commitCount === null ? null : commitCount === 1;
  const concentratedHistory = commitCount !== null && commitCount > 1 && timestampSpreadHours !== null ? timestampSpreadHours <= 1 / 12 : null;
  const metrics = { commitCount, timestampSpreadHours, singleCommitDump, concentratedHistory, readmeBytes, primaryLanguages, deploymentStatus, deploymentHttpStatus, warnings };
  if (repository && team.projectTitle && team.problemStatement) {
    try {
      const audit = await strictJson(auditSchema, 'Assess repository health only from the supplied metrics. Never infer or mention a project title or problem statement. A single commit or concentrated timestamps is a review flag, not proof of misconduct. README score is 0–100. Preserve the supplied deploymentStatus. Do not invent code-quality findings or treat missing metrics as facts.', metrics);
      if (audit.deploymentStatus !== deploymentStatus) throw new Error('Deployment status contradicts the probe');
      return { audit, warnings };
    } catch { warnings.push('AI audit unavailable; metadata-based fallback used'); }
  }
  return { audit: {
    commitHealth: commitCount === null ? 'Commit history unavailable' : commitCount === 0 ? 'No commits found' : singleCommitDump ? 'Single-commit history; manual review recommended' : concentratedHistory ? 'Concentrated commit timestamps; manual review recommended' : `${commitCount} commits on the default branch`,
    readmeScore: readmeBytes === null ? 0 : Math.min(100, Math.round(readmeBytes / 4000 * 100)), deploymentStatus,
    summary: [
      ...(readmeBytes !== null ? [`README size: ${readmeBytes} bytes.`] : []),
      ...(githubUrl && readmeBytes === null ? ['README data was unavailable. The reported zero is unassessed.'] : []),
      ...(primaryLanguages.length ? [`Primary languages: ${primaryLanguages.join(', ')}.`] : []),
      ...(deploymentHttpStatus !== null ? [`Deployment HEAD returned HTTP ${deploymentHttpStatus}.`] : []),
      ...warnings,
    ],
  }, warnings };
}
