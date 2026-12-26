import { parse } from 'csv-parse/sync';
import { z } from 'zod';
import { groupRoster, type Delimiter, memberCellNames, memberColumns, teamMembers, normalizeHeader, rosterAliases, teamMetadata } from '../../../packages/shared/src/teamMetadata.js';
import { ApiError, email, httpUrl } from '../middleware/auth.js';

const optionalUrl = z.string().trim().pipe(httpUrl.or(z.literal(''))).optional();
export const teamInput = z.object({
  name: z.string().trim().min(1).max(120),
  tableNumber: z.union([z.string(), z.number().finite()]).transform(String).pipe(z.string().trim().min(1).max(60)),
  githubUrl: optionalUrl,
  liveUrl: optionalUrl,
  leaderEmail: z.string().trim().pipe(email.or(z.literal(''))).default(''),
  leaderName: z.string().trim().max(120).optional(),
  members: z.union([z.string(), z.array(z.string())]).optional(),
  projectTitle: z.string().trim().max(500).optional(),
  problemStatement: z.string().optional(),
  track: z.string().trim().max(120).optional(),
}).transform(({ name, tableNumber, leaderEmail, ...metadata }) => ({ name, tableNumber, leaderEmail, ...teamMetadata({ ...metadata, members: teamMembers(metadata.members, metadata.leaderName) }) }));
const mappingSchema = z.record(z.string(), z.string().trim().min(1).nullable());
const teamArray = z.array(teamInput).min(1).max(500).refine((teams) => new Set(teams.map((team) => team.tableNumber.toLowerCase())).size === teams.length, 'Room/table labels must be unique (case-insensitive)');

export function parseTeamImport(body: unknown): z.infer<typeof teamInput>[] {
  let input = body;
  let delimiter: Delimiter = 'auto';
  let reviewed = false;
  let mapping: Record<string, string | null> = {};
  if (body && typeof body === 'object' && !Array.isArray(body)) {
    if ('delimiter' in body) delimiter = z.enum(['auto','keep','comma','single']).parse(body.delimiter);
    reviewed = 'teams' in body && 'reviewed' in body && body.reviewed === true;
    if ('columnMapping' in body) mapping = mappingSchema.parse(body.columnMapping);
    input = 'csv' in body ? body.csv : 'rows' in body ? body.rows : 'teams' in body ? body.teams : body;
  }
  for (const key of Object.keys(mapping)) if (!Object.hasOwn(rosterAliases, key)) throw new ApiError(400, `Unknown mapping field: ${key}. Map canonical field names to CSV headers.`);
  if (typeof input === 'string') {
    if (Buffer.byteLength(input, 'utf8') > 1_000_000) throw new ApiError(400, 'CSV must be smaller than 1 MB.');
    try {
      input = parse(input.trim(), {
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
    const result = Object.fromEntries(Object.entries(rosterAliases).flatMap(([field, names]) => {
      if (mapping[field] === null) return [];
      if (field === 'members') {
        const headers = memberColumns(Object.keys(row), mapping.members);
        const members = headers.flatMap((header) => {
          const value = (row as Record<string, unknown>)[header];
          if (typeof value === 'string') return memberCellNames(header, value, delimiter);
          if (Array.isArray(value) && value.every((name) => typeof name === 'string')) return value as string[];
          throw new ApiError(400, `Row ${index + 2}: invalid or missing member column ${header}`);
        });
        return [[field, members]];
      }
      const matches = entries.filter(([header]) => mapping[field] ? header.trim() === mapping[field] : names.includes(normalizeHeader(header)));
      if (matches.length > 1) throw new ApiError(400, `Row ${index + 2}: ambiguous ${field} columns; provide columnMapping`);
      if (!matches.length && mapping[field]) throw new ApiError(400, `Row ${index + 2}: mapped column ${mapping[field]} is missing`);
      return matches.length ? [[field, matches[0]![1]]] : [];
    }));
    if (result.members?.length && !('tableNumber' in result)) result.tableNumber = result.name;
    if (result.members?.length && !('name' in result)) result.name = result.tableNumber;
    if (reviewed && !teamMembers(result.members)?.some(n => n.toLowerCase() === String(result.leaderName ?? '').trim().toLowerCase())) delete result.leaderName;
    return result;
  });
  const rows = z.array(teamInput).max(10000).safeParse(input);
  const result = teamArray.safeParse(rows.success ? groupRoster(rows.data) : input);
  if (!result.success) throw new ApiError(400, result.error.issues.map((issue) => {
    const [row, ...field] = issue.path;
    return `${typeof row === 'number' ? `Row ${row + 2}${field.length ? ` (${field.join('.')})` : ''}` : 'Roster'}: ${issue.message}`;
  }).join('; '));
  return result.data;
}
