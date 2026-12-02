import { parse } from 'csv-parse/sync';
import { z } from 'zod';
import { ApiError, email, httpUrl } from '../middleware/auth.js';

export const teamInput = z.object({
  name: z.string().trim().min(1).max(120),
  tableNumber: z.union([z.number(), z.string().trim().regex(/^\d+$/).transform(Number)]).pipe(z.number().int().positive().max(100_000)),
  githubUrl: z.string().trim().pipe(httpUrl.or(z.literal(''))).default(''),
  liveUrl: z.string().trim().pipe(httpUrl.or(z.literal(''))).default(''),
  leaderEmail: z.string().trim().pipe(email),
  leaderName: z.string().trim().default(''),
  members: z.string().trim().default(''),
  projectTitle: z.string().trim().default(''),
}); // Unknown metadata columns are intentionally ignored.
const teamArray = z.array(teamInput).min(1).max(500)
  .refine((teams) => new Set(teams.map((team) => team.tableNumber)).size === teams.length, 'Table numbers must be unique');

export function parseTeamImport(body: unknown): z.infer<typeof teamInput>[] {
  let input = body;
  if (body && typeof body === 'object' && !Array.isArray(body)) {
    input = 'csv' in body ? body.csv : 'teams' in body ? body.teams : body;
  }
  if (typeof input === 'string') {
    if (Buffer.byteLength(input, 'utf8') > 1_000_000) throw new ApiError(400, 'CSV must be smaller than 1 MB.');
    try {
      input = parse(input.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim(), {
        columns: (headers: string[]) => {
          const columns = headers.map((header) => header.trim());
          if (new Set(columns).size !== columns.length || ['name', 'tableNumber', 'leaderEmail'].some((key) => !columns.includes(key))) {
            throw new Error('Use unique headers including name, tableNumber and leaderEmail.');
          }
          return columns;
        }, trim: true, skip_empty_lines: true, max_record_size: 1_000_000,
      });
    } catch (error) {
      throw new ApiError(400, `Invalid CSV: ${error instanceof Error ? error.message : 'Check headers and quoted cells.'}`);
    }
  }
  const result = teamArray.safeParse(input);
  if (!result.success) {
    throw new ApiError(400, result.error.issues.map((issue) => {
      const [row, ...field] = issue.path;
      return `${typeof row === 'number' ? `Row ${row + 2}${field.length ? ` (${field.join('.')})` : ''}` : 'Roster'}: ${issue.message}`;
    }).join('; '));
  }
  return result.data;
}
