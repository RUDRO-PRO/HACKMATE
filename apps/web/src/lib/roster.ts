import Papa from 'papaparse';
import type { TeamInput } from './api';

export function parseRoster(csv: string): TeamInput[] {
  if (new TextEncoder().encode(csv).length > 1_000_000) throw new Error('CSV must be smaller than 1 MB.');
  const result = Papa.parse<string[]>(csv.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim(), { skipEmptyLines: 'greedy' });
  if (result.errors.length) throw new Error(result.errors[0]!.message);
  const columns = result.data[0]?.map((column) => column.trim());
  if (!columns || new Set(columns).size !== columns.length || ['name', 'tableNumber', 'leaderEmail'].some((column) => !columns.includes(column))) throw new Error('Use unique name, tableNumber, leaderEmail headers, with optional githubUrl, liveUrl, leaderName, members and projectTitle.');
  const rows = result.data.slice(1);
  if (!rows.length || rows.length > 500) throw new Error('Each import must contain 1–500 teams.');
  const used = new Set<number>();
  return rows.map((row, index) => {
    if (row.length !== columns.length) throw new Error(`Row ${index + 2}: column count does not match the header.`);
    const values = Object.fromEntries(columns.map((column, position) => [column, row[position]?.trim() ?? '']));
    const tableNumber = Number(values.tableNumber);
    if (!/^\d+$/.test(values.tableNumber ?? '') || !Number.isInteger(tableNumber) || tableNumber < 1 || tableNumber > 100_000 || used.has(tableNumber)) throw new Error(`Row ${index + 2}: table number must be unique and between 1 and 100000.`);
    used.add(tableNumber);
    if (!values.name || values.name.length > 120) throw new Error(`Row ${index + 2}: team name must contain 1–120 characters.`);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.leaderEmail ?? '') || values.leaderEmail!.length > 254) throw new Error(`Row ${index + 2}: enter a valid leader email.`);
    for (const key of ['githubUrl', 'liveUrl']) if (values[key]) {
      try { const url = new URL(values[key]); if (!['http:', 'https:'].includes(url.protocol) || values[key].length > 2048) throw new Error(); }
      catch { throw new Error(`Row ${index + 2}: ${key} must be an HTTP or HTTPS URL.`); }
    }
    return { name: values.name, tableNumber, leaderEmail: values.leaderEmail!.toLowerCase(), githubUrl: values.githubUrl ?? '', liveUrl: values.liveUrl ?? '', leaderName: values.leaderName ?? '', members: values.members ?? '', projectTitle: values.projectTitle ?? '' };
  });
}

