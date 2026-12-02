import Papa from 'papaparse';
import type { TeamInput } from './api';

export type CanonicalField =
  | 'name'
  | 'tableNumber'
  | 'leaderEmail'
  | 'leaderName'
  | 'members'
  | 'projectTitle'
  | 'track'
  | 'githubUrl'
  | 'liveUrl';

export interface FieldDefinition {
  key: CanonicalField;
  label: string;
  required: boolean;
  aliases: string[];
}

export const CANONICAL_FIELDS: FieldDefinition[] = [
  { key: 'name', label: 'Team Name', required: true, aliases: ['name', 'team', 'teamname', 'squad'] },
  { key: 'tableNumber', label: 'Room / Table', required: true, aliases: ['tablenumber', 'table', 'tableno', 'room', 'roomnumber', 'roomtable', 'location', 'desk', 'booth'] },
  { key: 'leaderEmail', label: 'Leader Email', required: true, aliases: ['leaderemail', 'email', 'teamemail', 'contact'] },
  { key: 'leaderName', label: 'Leader Name', required: false, aliases: ['leadername', 'leader', 'contactname'] },
  { key: 'members', label: 'Members', required: false, aliases: ['members', 'teammembers'] },
  { key: 'projectTitle', label: 'Project Title', required: false, aliases: ['projecttitle', 'project', 'projectname'] },
  { key: 'track', label: 'Track', required: false, aliases: ['track', 'category'] },
  { key: 'githubUrl', label: 'GitHub URL', required: false, aliases: ['githuburl', 'github', 'repository', 'repo'] },
  { key: 'liveUrl', label: 'Live URL', required: false, aliases: ['liveurl', 'demo', 'demourl', 'website'] },
];

export type ColumnMapping = Partial<Record<CanonicalField, string>>;

export interface InspectedCsv {
  headers: string[];
  rows: string[][];
  autoMapping: ColumnMapping;
  ambiguousFields: CanonicalField[];
}

export function normalizeHeader(value: string): string {
  return value.trim().toLowerCase().replace(/[ _-]/g, '');
}

export function inspectCsv(csv: string): InspectedCsv {
  if (new TextEncoder().encode(csv).length > 1_000_000) {
    throw new Error('CSV must be smaller than 1 MB.');
  }
  const normalized = csv.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
  if (!normalized) {
    throw new Error('Paste or upload a CSV file with a header row and at least one team.');
  }
  const result = Papa.parse<string[]>(normalized, { skipEmptyLines: 'greedy' });
  if (result.errors.length) {
    throw new Error(result.errors[0]!.message);
  }
  const headers = result.data[0]?.map((column) => column.trim()) ?? [];
  if (!headers.length || headers.some((header) => !header)) {
    throw new Error('CSV header row cannot contain blank column names.');
  }
  const normalizedHeaders = headers.map(normalizeHeader);
  if (new Set(normalizedHeaders).size !== headers.length) {
    throw new Error('Duplicate column headers found (ignoring spaces, dashes, and underscores). Rename duplicate columns.');
  }
  const rows = result.data.slice(1);
  if (!rows.length || rows.length > 500) {
    throw new Error('Each import must contain 1–500 teams.');
  }
  for (const [index, row] of rows.entries()) {
    if (row.length !== headers.length) {
      throw new Error(`Row ${index + 2}: expected ${headers.length} columns, found ${row.length}.`);
    }
  }

  const autoMapping: ColumnMapping = {};
  const ambiguousFields: CanonicalField[] = [];
  for (const def of CANONICAL_FIELDS) {
    const matches = headers.filter((header) => def.aliases.includes(normalizeHeader(header)));
    if (matches.length === 1) {
      autoMapping[def.key] = matches[0]!;
    } else if (matches.length > 1) {
      ambiguousFields.push(def.key);
    }
  }

  return { headers, rows, autoMapping, ambiguousFields };
}

export function validateMappedRoster(
  headers: string[],
  rows: string[][],
  mapping: ColumnMapping,
  existingTableNumbers: string[] = [],
): TeamInput[] {
  const headerIndex = new Map<string, number>();
  headers.forEach((header, idx) => headerIndex.set(header, idx));

  for (const def of CANONICAL_FIELDS) {
    const mapped = mapping[def.key]?.trim();
    if (def.required && !mapped) {
      throw new Error(`Map the required "${def.label}" column above before validating.`);
    }
    if (mapped && !headerIndex.has(mapped)) {
      throw new Error(`Mapped column "${mapped}" for ${def.label} does not exist in CSV headers.`);
    }
  }

  const existingKeys = new Set(existingTableNumbers.map((value) => value.trim().toLowerCase()).filter(Boolean));
  const seenKeys = new Set<string>();

  const readCell = (row: string[], field: CanonicalField): string => {
    const header = mapping[field];
    if (!header) return '';
    const idx = headerIndex.get(header);
    return idx === undefined ? '' : (row[idx]?.trim() ?? '');
  };

  return rows.map((row, index) => {
    const rowNum = index + 2;
    const name = readCell(row, 'name');
    if (!name || name.length > 120) {
      throw new Error(`Row ${rowNum}: team name must contain 1–120 characters.`);
    }

    const tableNumber = readCell(row, 'tableNumber');
    if (!tableNumber || tableNumber.length > 60) {
      throw new Error(`Row ${rowNum}: Room / Table label must contain 1–60 characters (e.g. Room-204 / T-12).`);
    }
    const tableKey = tableNumber.toLowerCase();
    if (seenKeys.has(tableKey)) {
      throw new Error(`Row ${rowNum}: duplicate Room / Table "${tableNumber}" in CSV (case-insensitive).`);
    }
    if (existingKeys.has(tableKey)) {
      throw new Error(`Row ${rowNum}: Room / Table "${tableNumber}" already exists in this event.`);
    }
    seenKeys.add(tableKey);

    const leaderEmail = readCell(row, 'leaderEmail').toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(leaderEmail) || leaderEmail.length > 254) {
      throw new Error(`Row ${rowNum}: enter a valid leader email.`);
    }

    const githubUrl = readCell(row, 'githubUrl');
    const liveUrl = readCell(row, 'liveUrl');
    for (const [label, value] of [['GitHub URL', githubUrl], ['Live URL', liveUrl]] as const) {
      if (value) {
        try {
          const url = new URL(value);
          if (!['http:', 'https:'].includes(url.protocol) || value.length > 2048) throw new Error();
        } catch {
          throw new Error(`Row ${rowNum}: ${label} must be an HTTP or HTTPS URL.`);
        }
      }
    }

    const leaderName = readCell(row, 'leaderName');
    if (leaderName.length > 120) throw new Error(`Row ${rowNum}: leader name must be at most 120 characters.`);
    const projectTitle = readCell(row, 'projectTitle');
    if (projectTitle.length > 500) throw new Error(`Row ${rowNum}: project title must be at most 500 characters.`);
    const track = readCell(row, 'track');
    if (track.length > 120) throw new Error(`Row ${rowNum}: track must be at most 120 characters.`);

    const rawMembers = readCell(row, 'members');
    const members = rawMembers ? rawMembers.split(/[;|]/).map((entry) => entry.trim()).filter(Boolean) : [];

    return {
      name,
      tableNumber,
      leaderEmail,
      leaderName,
      members,
      projectTitle,
      track,
      githubUrl,
      liveUrl,
    };
  });
}

export function serializeColumnMapping(mapping: ColumnMapping): Record<string, string> | undefined {
  const entries = Object.entries(mapping).filter((entry): entry is [string, string] => Boolean(entry[1]?.trim()));
  return entries.length ? Object.fromEntries(entries) : undefined;
}
