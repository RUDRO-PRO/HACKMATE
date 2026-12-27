import Papa from 'papaparse';
import { assignRosterTables, type ReservedTable, rosterDelimiter, detectRoster, groupImportRows, rosterContact, rosterMemberHeaders, ROSTER_WARNING, type Delimiter, memberCellNames, teamMembers, normalizeHeader, teamMetadata, type RosterField } from '@hackmate/shared/teamMetadata';
import type { TeamInput } from './api';

export type CanonicalField = RosterField;
export { normalizeHeader, ROSTER_WARNING };

export interface FieldDefinition {
  key: CanonicalField;
  label: string;
  required: boolean;
}

export const CANONICAL_FIELDS: FieldDefinition[] = [
  { key: 'name', label: 'Team Name', required: true },
  { key: 'tableNumber', label: 'Room / Table', required: false },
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
  inferredName: boolean;
}

export function populatedOptionalColumns(teams: TeamInput[]): FieldDefinition[] {
  return CANONICAL_FIELDS.filter(({ key, required }) => !required && key !== 'tableNumber' && teams.some((team) => team[key]?.length));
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
  const result = Papa.parse<string[]>(normalized, { delimiter: rosterDelimiter(normalized), skipEmptyLines: 'greedy' });
  if (result.errors.length) {
    const issue = result.errors[0]!;
    throw new Error((issue.row == null ? '' : 'Row ' + (issue.row + 1) + ': ') + issue.message);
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

  const autoMapping = detectRoster(headers);
  const inferredName = !autoMapping.name || [autoMapping.members, autoMapping.leaderName, autoMapping.tableNumber].includes(autoMapping.name);
  return { headers, rows, autoMapping, inferredName };
}

export function validateMappedRoster(
  headers: string[],
  rows: string[][],
  mapping: ColumnMapping,
  existingTableNumbers: string[] = [],
  delimiter: Delimiter = 'auto',
): TeamInput[] {
  return prepareMappedRoster(headers, rows, mapping, existingTableNumbers.map(tableNumber => ({ tableNumber })), delimiter).teams;
}

export function prepareMappedRoster(
  headers: string[], rows: string[][], mapping: ColumnMapping, reserved: ReservedTable[], delimiter: Delimiter = 'auto',
) {
  const headerIndex = new Map<string, number>();
  headers.forEach((header, idx) => headerIndex.set(header, idx));

  for (const def of CANONICAL_FIELDS) {
    const mapped = mapping[def.key]?.trim();
    if (def.required && !mapped) {
      throw new Error(ROSTER_WARNING);
    }
    if (mapped && !headerIndex.has(mapped)) {
      throw new Error(`Mapped column "${mapped}" for ${def.label} does not exist in CSV headers.`);
    }
  }

  const existingKeys = new Map(reserved.map(t => [t.tableNumber.trim().toLowerCase(), t.name?.toLowerCase()]));


  const readCell = (row: string[], field: CanonicalField): string => {
    const header = mapping[field];
    if (!header) return '';
    const idx = headerIndex.get(header);
    return idx === undefined ? '' : (row[idx]?.trim() ?? '');
  };

  const memberHeaders = rosterMemberHeaders(headers, mapping);
  const teams = rows.map((row, index) => {
    const rowNum = index + 2;
    const name = readCell(row, 'name');
    if (!name || name.length > 120) {
      throw new Error(`Row ${rowNum}: team name must contain 1–120 characters.`);
    }

    const tableNumber = readCell(row, 'tableNumber');
    if (tableNumber.length > 60) {
      throw new Error(`Row ${rowNum}: Room / Table label must contain 1–60 characters.`);
    }
    const tableKey = tableNumber.toLowerCase();
    if (existingKeys.has(tableKey) && existingKeys.get(tableKey) !== name.toLowerCase()) {
      throw new Error(`Row ${rowNum}: Room / Table "${tableNumber}" already exists in this event.`);
    }


    const { leaderEmail, leaderName } = rosterContact(headers, mapping, h => row[headerIndex.get(h)!]?.trim() ?? '');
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

    if (leaderName.length > 120) throw new Error(`Row ${rowNum}: leader name must be at most 120 characters.`);
    const projectTitle = readCell(row, 'projectTitle');
    if (projectTitle.length > 500) throw new Error(`Row ${rowNum}: project title must be at most 500 characters.`);
    const track = readCell(row, 'track');
    if (track.length > 120) throw new Error(`Row ${rowNum}: track must be at most 120 characters.`);

    const names = memberHeaders.flatMap((header) =>
      memberCellNames(header, row[headerIndex.get(header)!] ?? '', delimiter));
    if (names.some(name => name.trim().length > 200)) throw new Error('Row ' + rowNum + ': member names cannot exceed 200 characters.');
    return {
      name, tableNumber, leaderEmail,
      ...teamMetadata({ leaderName, members: teamMembers(names, leaderName), projectTitle,
        problemStatement: readCell(row, 'problemStatement'), track, githubUrl, liveUrl }),
    };
  });
  const grouped = groupImportRows(teams);
  if (grouped.length > 500) throw new Error('Import up to 500 teams at a time.');
  const result = assignRosterTables(grouped, reserved);
  const keys = new Set<string>();
  for (const team of result.teams) {
    const key = team.tableNumber.toLowerCase();
    if (keys.has(key)) throw new Error('Conflicting teams at table ' + team.tableNumber + '. Check the room or table mapping.');
    keys.add(key);
  }
  return result;
}

export function serializeColumnMapping(mapping: ColumnMapping): Record<string, string | null> {
  return Object.fromEntries(CANONICAL_FIELDS.map(({ key }) => [key, mapping[key] ?? null]));
}
