import Papa from 'papaparse';
import { groupRoster, type Delimiter, memberCellNames, memberColumns, teamMembers, normalizeHeader, rosterAliases, teamMetadata, type RosterField } from '@hackmate/shared/teamMetadata';
import type { TeamInput } from './api';

export type CanonicalField = RosterField;
export { normalizeHeader };

export interface FieldDefinition {
  key: CanonicalField;
  label: string;
  required: boolean;
}

export const CANONICAL_FIELDS: FieldDefinition[] = [
  { key: 'name', label: 'Team Name', required: true },
  { key: 'tableNumber', label: 'Team ID or Room / Table', required: true },
  { key: 'leaderEmail', label: 'Leader Email', required: false },
  { key: 'leaderName', label: 'Leader Name', required: false },
  { key: 'members', label: 'Members', required: false },
  { key: 'projectTitle', label: 'Project Title', required: false },
  { key: 'problemStatement', label: 'Problem Statement', required: false },
  { key: 'track', label: 'Track', required: false },
  { key: 'githubUrl', label: 'GitHub URL', required: false },
  { key: 'liveUrl', label: 'Live URL', required: false },
];

export type ColumnMapping = Partial<Record<CanonicalField, string>>;

export interface InspectedCsv {
  headers: string[];
  rows: string[][];
  autoMapping: ColumnMapping;
  ambiguousFields: CanonicalField[];
}

export function populatedOptionalColumns(teams: TeamInput[]): FieldDefinition[] {
  return CANONICAL_FIELDS.filter(({ key, required }) => !required && teams.some((team) => team[key]?.length));
}

export function rosterCell(team: TeamInput, key: CanonicalField, separator = ', '): string | undefined {
  const value = team[key];
  return Array.isArray(value) ? value.join(separator) : value;
}

export function inspectCsv(csv: string): InspectedCsv {
  if (new TextEncoder().encode(csv).length > 1_000_000) {
    throw new Error('CSV must be smaller than 1 MB.');
  }
  const normalized = csv.trim();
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
  if (!rows.length || rows.length > 10000) {
    throw new Error('Each import must contain 1–10,000 rows.');
  }
  for (const [index, row] of rows.entries()) {
    if (row.length !== headers.length) {
      throw new Error(`Row ${index + 2}: expected ${headers.length} columns, found ${row.length}.`);
    }
  }

  const autoMapping: ColumnMapping = {};
  const ambiguousFields: CanonicalField[] = [];
  for (const def of CANONICAL_FIELDS) {
    const matches = def.key === 'members' ? memberColumns(headers) : headers.filter((header) => rosterAliases[def.key].includes(normalizeHeader(header)));
    if (matches.length === 1 || (def.key === 'members' && matches.length > 0)) {
      autoMapping[def.key] = matches[0]!;
    } else if (matches.length > 1) {
      ambiguousFields.push(def.key);
    }
  }

  if (autoMapping.members) {
    if (!autoMapping.tableNumber && autoMapping.name && !ambiguousFields.includes('tableNumber')) autoMapping.tableNumber = autoMapping.name;
    if (!autoMapping.name && autoMapping.tableNumber) autoMapping.name = autoMapping.tableNumber;
  }
  return { headers, rows, autoMapping, ambiguousFields };
}

export function validateMappedRoster(
  headers: string[],
  rows: string[][],
  mapping: ColumnMapping,
  existingTableNumbers: string[] = [],
  delimiter: Delimiter = 'auto',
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


  const readCell = (row: string[], field: CanonicalField): string => {
    const header = mapping[field];
    if (!header) return '';
    const idx = headerIndex.get(header);
    return idx === undefined ? '' : (row[idx]?.trim() ?? '');
  };

  const teams = rows.map((row, index) => {
    const rowNum = index + 2;
    const name = readCell(row, 'name');
    if (!name || name.length > 120) {
      throw new Error(`Row ${rowNum}: team name must contain 1–120 characters.`);
    }

    const tableNumber = readCell(row, 'tableNumber');
    if (!tableNumber || tableNumber.length > 60) {
      throw new Error(`Row ${rowNum}: Room / Table label must contain 1–60 characters.`);
    }
    const tableKey = tableNumber.toLowerCase();
    if (existingKeys.has(tableKey)) {
      throw new Error(`Row ${rowNum}: Room / Table "${tableNumber}" already exists in this event.`);
    }


    const leaderEmail = readCell(row, 'leaderEmail').toLowerCase();
    if (leaderEmail && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(leaderEmail) || leaderEmail.length > 254)) {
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

    const names = memberColumns(headers, mapping.members ?? null).flatMap((header) =>
      memberCellNames(header, row[headerIndex.get(header)!] ?? '', delimiter));
    return {
      name, tableNumber, leaderEmail,
      ...teamMetadata({ leaderName, members: teamMembers(names, leaderName), projectTitle,
        problemStatement: readCell(row, 'problemStatement'), track, githubUrl, liveUrl }),
    };
  });
  const grouped = groupRoster(teams);
  if (grouped.length > 500) throw new Error('Import up to 500 teams at a time.');
  if (new Set(grouped.map(t => t.tableNumber.toLowerCase())).size !== grouped.length) throw new Error('Conflicting rows for the same table. Check the team name and member columns.');
  return grouped;
}

export function serializeColumnMapping(mapping: ColumnMapping): Record<string, string | null> {
  return Object.fromEntries(CANONICAL_FIELDS.map(({ key }) => [key, mapping[key] ?? null]));
}
