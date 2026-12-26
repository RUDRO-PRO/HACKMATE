import { inspectCsv, validateMappedRoster } from './roster';
import { memberCellNames, memberColumns } from '@hackmate/shared/teamMetadata';

self.onmessage = ({ data }) => {
  let info;
  try {
    info = inspectCsv(data.csv);
    const teams = validateMappedRoster(info.headers, info.rows, data.mapping ?? info.autoMapping, data.tables, data.delimiter);
    const mapping = data.mapping ?? info.autoMapping;
    const columns = memberColumns(info.headers, mapping.members ?? null);
    let ambiguous = 0;
    let repeatedNames = 0;
    const seen = new Map<string, Set<string>>();
    const table = info.headers.indexOf(mapping.tableNumber);
    for (const header of columns) {
      const index = info.headers.indexOf(header);
      for (const row of info.rows) {
        const cell = row[index] ?? '';
        const key = row[table]?.trim().toLowerCase() ?? '';
        const names = seen.get(key) ?? new Set<string>();
        seen.set(key, names);
        for (const value of memberCellNames(header, cell, data.delimiter)) {
          const name = value.trim().toLowerCase();
          if (!name) continue;
          if (names.has(name)) repeatedNames++;
          names.add(name);
        }
        if (data.delimiter === 'auto' && cell.includes(',') &&
            memberCellNames(header, cell).length > memberCellNames(header, cell, 'keep').length) ambiguous++;
      }
    }
    self.postMessage({ info, teams, ambiguous, repeatedNames });
  } catch (error) {
    self.postMessage({ info, error: error instanceof Error ? error.message : 'Invalid roster' });
  }
};
