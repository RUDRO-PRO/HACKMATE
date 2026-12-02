import { parse } from 'csv-parse/sync';
import { z } from 'zod';
import { ApiError, email, httpUrl } from '../middleware/auth.js';

export const teamInput = z.object({
  name: z.string().trim().min(1).max(120),
  tableNumber: z.union([z.string(), z.number().finite()]).transform(String).pipe(z.string().trim().min(1).max(60)),
  githubUrl: z.string().trim().pipe(httpUrl.or(z.literal(''))).default(''),
  liveUrl: z.string().trim().pipe(httpUrl.or(z.literal(''))).default(''),
  leaderEmail: z.string().trim().pipe(email),
  leaderName: z.string().trim().max(120).default(''),
  members: z.union([z.string().transform((v) => v.split(/[;|]/)), z.array(z.string())]).default([]).transform((v) => v.map((s) => s.trim()).filter(Boolean)),
  projectTitle: z.string().trim().max(500).default(''),
  track: z.string().trim().max(120).default(''),
});
const aliases: Record<string, string[]> = {
  name: ['name', 'team', 'teamname', 'squad'],
  tableNumber: ['tablenumber', 'table', 'tableno', 'room', 'roomnumber', 'roomtable', 'location', 'desk', 'booth'],
  leaderEmail: ['leaderemail', 'email', 'teamemail', 'contact'],
  leaderName: ['leadername', 'leader', 'contactname'], members: ['members', 'teammembers'],
  projectTitle: ['projecttitle', 'project', 'projectname'], track: ['track', 'category'],
  githubUrl: ['githuburl', 'github', 'repository', 'repo'], liveUrl: ['liveurl', 'demo', 'demourl', 'website'],
};
const normalizeHeader = (v: string) => v.trim().toLowerCase().replace(/[ _-]/g, '');
const mappingSchema = z.record(z.string(), z.string().trim().min(1));
const teamArray = z.array(teamInput).min(1).max(500).refine((teams) => new Set(teams.map((team) => team.tableNumber.toLowerCase())).size === teams.length, 'Room/table labels must be unique (case-insensitive)');

export function parseTeamImport(body: unknown): z.infer<typeof teamInput>[] {
  let input = body;
  let mapping: Record<string, string> = {};
  if (body && typeof body === 'object' && !Array.isArray(body)) {
    if ('columnMapping' in body) mapping = mappingSchema.parse(body.columnMapping);
    input = 'csv' in body ? body.csv : 'rows' in body ? body.rows : 'teams' in body ? body.teams : body;
  }
  for (const key of Object.keys(mapping)) if (!Object.hasOwn(aliases, key)) throw new ApiError(400, `Unknown mapping field: ${key}. Map canonical field names to CSV headers.`);
  if (typeof input === 'string') {
    if (Buffer.byteLength(input, 'utf8') > 1_000_000) throw new ApiError(400, 'CSV must be smaller than 1 MB.');
    try {
      input = parse(input.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim(), {
        columns: (headers: string[]) => {
          const columns = headers.map((header) => header.trim());
          if (new Set(columns.map(normalizeHeader)).size !== columns.length) throw new Error('Duplicate column headers');
          return columns;
        }, trim: true, skip_empty_lines: true, max_record_size: 1_000_000,
      });
    } catch (error) { throw new ApiError(400, `Invalid CSV: ${error instanceof Error ? error.message : 'Check headers and quoted cells.'}`); }
  }
  if (Array.isArray(input)) input = input.map((row: unknown, index) => {
    if (!row || typeof row !== 'object' || Array.isArray(row)) throw new ApiError(400, `Row ${index + 2}: expected an object`);
    const entries = Object.entries(row);
    return Object.fromEntries(Object.entries(aliases).flatMap(([field, names]) => {
      const matches = entries.filter(([header]) => mapping[field] ? header.trim() === mapping[field] : names.includes(normalizeHeader(header)));
      if (matches.length > 1) throw new ApiError(400, `Row ${index + 2}: ambiguous ${field} columns; provide columnMapping`);
      if (!matches.length && mapping[field]) throw new ApiError(400, `Row ${index + 2}: mapped column ${mapping[field]} is missing`);
      return matches.length ? [[field, matches[0]![1]]] : [];
    }));
  });
  const result = teamArray.safeParse(input);
  if (!result.success) throw new ApiError(400, result.error.issues.map((issue) => {
    const [row, ...field] = issue.path;
    return `${typeof row === 'number' ? `Row ${row + 2}${field.length ? ` (${field.join('.')})` : ''}` : 'Roster'}: ${issue.message}`;
  }).join('; '));
  return result.data;
}
