import { parse } from 'csv-parse/sync';
import { z } from 'zod';
import { assignRosterTables, rosterDelimiter, detectRoster, groupImportRows, rosterContact, rosterMemberHeaders, ROSTER_WARNING, type RosterField, type Delimiter, memberCellNames, teamMembers, normalizeHeader, rosterAliases, teamMetadata } from '../../../packages/shared/src/teamMetadata.js';
import { ApiError, email, httpUrl } from '../middleware/auth.js';

const MAX_ROWS = 2_000;
const MAX_COLUMNS = 30;

function stripFormulaPrefix(s: string): string {
  // Trimming removes leading tabs and carriage returns before checking the first visible character.
  if (/^-(?:\d+(?:\.\d+)?|\.\d+|\(?\d[\d ()-]{5,}\d)$/.test(s)) return s;
  return /^[=+@-]/.test(s) ? "'" + s : s;
}

const importText = z.string().trim().overwrite(stripFormulaPrefix);
const optionalUrl = z.string().trim().pipe(httpUrl.or(z.literal(''))).optional();
export const teamInput = z.object({
  name: importText.min(1).max(120),
  tableNumber: z.union([z.string(), z.number().finite()]).transform(String).pipe(importText.max(60)),
  githubUrl: optionalUrl,
  liveUrl: optionalUrl,
  leaderEmail: z.string().trim().pipe(email.or(z.literal(''))).default(''),
  leaderName: importText.max(120).optional(),
  members: z.union([z.string().transform(value => teamMembers(value) ?? []), z.array(z.string())]).pipe(z.array(importText.max(200))).optional(),
  projectTitle: importText.max(500).optional(),
  problemStatement: importText.max(2000).optional(),
  track: importText.max(120).optional(),
}).transform(({ name, tableNumber, leaderEmail, ...metadata }) => ({ name, tableNumber, leaderEmail, ...teamMetadata({ ...metadata, members: teamMembers(metadata.members, metadata.leaderName) }) }));
const mappingSchema = z.record(z.string(), z.string().trim().min(1).nullable());
const teamArray = z.array(teamInput).min(1).max(500).refine((teams) => new Set(teams.filter(t => t.tableNumber).map(t => t.tableNumber.toLowerCase())).size === teams.filter(t => t.tableNumber).length, 'Room/table labels must be unique (case-insensitive)');

export function parseTeamImport(body: unknown, deferTables = false): z.infer<typeof teamInput>[] {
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
    const csv = input.trim();
    if (csv.includes('\0') || /^(?:PK\x03\x04|%PDF|\x7fELF|MZ|[\x89\uFFFD]PNG)/.test(csv)) {
      throw new ApiError(400, 'Invalid CSV: binary files are not supported.');
    }
    try {
      input = parse(csv, {
        delimiter: rosterDelimiter(csv),
        columns: (headers: string[]) => {
          if (headers.length > MAX_COLUMNS) throw new Error('Too many columns (maximum 30)');
          const columns = headers.map((header) => header.trim());
          if (new Set(columns.map(normalizeHeader)).size !== columns.length) throw new Error('Duplicate column headers');
          return columns;
        }, trim: true, skip_empty_lines: true, max_record_size: 16_384, to: MAX_ROWS + 1,
      });
    } catch (error) { throw new ApiError(400, `Invalid CSV: ${error instanceof Error ? error.message : 'Check headers and quoted cells.'}`); }
  }
  if (Array.isArray(input) && input.length > MAX_ROWS) throw new ApiError(400, 'Too many rows (maximum 2000).');
  if (Array.isArray(input)) input = input.map((row: unknown, index) => {
    if (!row || typeof row !== 'object' || Array.isArray(row)) throw new ApiError(400, 'Row ' + (index + 2) + ': expected an object');
    const headers = Object.keys(row);
    if (headers.length > MAX_COLUMNS) throw new ApiError(400, 'Too many columns (maximum 30).');
    const source = row as Record<string, unknown>;
    const fields = detectRoster(headers);
    for (const [key, header] of Object.entries(mapping)) {
      if (!header) delete fields[key as RosterField];
      else {
        if (!headers.includes(header)) throw new ApiError(400, 'Row ' + (index + 2) + ': missing column ' + header);
        fields[key as RosterField] = header;
      }
    }
    if (!fields.name) throw new ApiError(400, ROSTER_WARNING);
    const read = (header: string) => String(source[header] ?? '').trim();
    const result: Record<string, unknown> = Object.fromEntries(Object.entries(fields).map(([key, header]) => [key, source[header]]));
    const members = rosterMemberHeaders(headers, fields).flatMap(header => {
      const value = source[header];
      if (value == null) return [];
      if (typeof value === 'string') return memberCellNames(header, value, delimiter);
      if (Array.isArray(value) && value.every(name => typeof name === 'string')) return value as string[];
      throw new ApiError(400, 'Row ' + (index + 2) + ': invalid member column ' + header);
    });
    const contact = rosterContact(headers, fields, read);
    if (reviewed && !teamMembers(members)?.some(n => n.toLowerCase() === contact.leaderName.toLowerCase())) contact.leaderName = '';
    return { ...result, ...contact, members, tableNumber: result.tableNumber ?? '' };
  });
  const rows = z.array(teamInput).min(1).safeParse(input);
  let grouped: z.infer<typeof teamInput>[] = [];
  if (rows.success) {
    try { grouped = groupImportRows(rows.data); }
    catch (error) { throw new ApiError(400, error instanceof Error ? error.message : ROSTER_WARNING); }
  }
  const result = rows.success ? teamArray.safeParse(grouped) : rows;
  if (!result.success) throw new ApiError(400, result.error.issues.map((issue) => {
    const [row, ...field] = issue.path;
    return `${typeof row === 'number' ? `Row ${row + 2}${field.length ? ` (${field.join('.')})` : ''}` : 'Roster'}: ${issue.message}`;
  }).join('; '));
  return deferTables ? result.data : assignRosterTables(result.data).teams;
}
