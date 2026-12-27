export const teamTextFields = ['problemStatement', 'projectTitle', 'track', 'leaderName', 'githubUrl', 'liveUrl'] as const;
type TeamTextField = typeof teamTextFields[number];

export type TeamMetadata = Partial<Record<TeamTextField, string>> & { members?: string[] };
export type TeamMetadataInput = Partial<Record<TeamTextField, string | null | undefined>> & {
  members?: string | readonly string[] | null | undefined;
};

export function teamText(value: string | null | undefined): string | undefined {
  return value?.trim() || undefined;
}

export function teamMembers(value: TeamMetadataInput['members'], leaderName?: string): string[] | undefined {
  const entries = typeof value === 'string' ? value.split(/[;|\n]/) : value ?? [];
  const names = new Map<string, string>();
  for (const entry of [...entries, leaderName ?? '']) {
    const name = entry.trim();
    if (name && !names.has(name.toLowerCase())) names.set(name.toLowerCase(), name);
  }
  return names.size ? [...names.values()] : undefined;
}

// A recognized members column selects the complete CSV roster, including numbered member columns.
export function memberColumns(headers: string[], mapped?: string | null): string[] {
  if (mapped === null) return [];
  const recognized = headers.filter((header) => rosterAliases.members.includes(normalizeHeader(header)) || /^(member|additionalmember)s?\d+(name)?$/.test(normalizeHeader(header)));
  return mapped && !recognized.includes(mapped) ? [mapped] : recognized;
}

export type Delimiter = 'auto' | 'comma' | 'keep' | 'single';
export interface Participant {
  memberId: string;
  confirmedName?: boolean;
  fullName: string;
  email?: string;
  role?: string;
  isEligible: boolean;
  status: 'active' | 'withdrawn' | 'absent';
}

export function memberCellNames(header: string, value: string, rule: Delimiter = 'auto'): string[] {
  if (rule === 'single') return [value];
  return value.split(/[;|\n]/).flatMap(part => {
    if (rule === 'keep' || (rule === 'auto' && /^((additional)?member\d+(name)?|participant|participantname|membername|fullname|studentname|name|member)$/.test(normalizeHeader(header)))) return [part];
    if (rule === 'auto' && /,\s*(jr|sr|ii|iii|iv)\.?\s*$/i.test(part)) return [part];
    return part.split(',');
  });
}

export function groupRoster<T extends {name: string; tableNumber: string; members?: string[] | undefined}>(rows: T[]): T[] {
  const byTable = new Map<string, T>();
  for (const row of rows) {
    const key = row.tableNumber.toLowerCase();
    const previous = byTable.get(key);
    if (!previous) byTable.set(key, row);
    else if (previous.name.toLowerCase() === row.name.toLowerCase() && previous.members?.length && row.members?.length) {
      previous.members = teamMembers([...previous.members, ...row.members]);
    } else return rows;
  }
  return [...byTable.values()];
}

export function teamMetadata(source: TeamMetadataInput): TeamMetadata {
  const result: TeamMetadata = {};
  for (const key of teamTextFields) {
    const value = teamText(source[key]);
    if (value) result[key] = value;
  }
  const members = teamMembers(source.members);
  if (members) result.members = members;
  return result;
}

export type RosterField = 'name' | 'tableNumber' | 'leaderEmail' | keyof TeamMetadata;
export const rosterAliases: Record<RosterField, string[]> = {
  name: ['teamname', 'team', 'squad', 'group', 'projectname', 'project'],
  tableNumber: ['tablenumber', 'table', 'tableno', 'room', 'roomnumber', 'roomtable', 'location', 'desk', 'booth', 'slot', 'teamid'],
  leaderEmail: ['leaderemail', 'email', 'teamemail', 'contact'],
  leaderName: ['teamleader', 'teamleadername', 'teamlead', 'leadername', 'teamleadname', 'leader', 'contactname', 'captain'],
  members: ['studentname', 'teammates', 'member', 'name', 'participant', 'participantname', 'membername', 'fullname', 'additionalmembers', 'additionalmember', 'members', 'teammembers', 'membernames', 'participants', 'member1', 'member2', 'member3', 'member4', 'member5', 'member6'],
  projectTitle: ['projecttitle', 'project', 'projectname'],
  problemStatement: ['problemstatement', 'problem', 'ps', 'challenge', 'statement', 'themedescription'],
  track: ['track', 'theme', 'category', 'domain', 'problem'],
  githubUrl: ['githuburl', 'github', 'repository', 'repo'],
  liveUrl: ['liveurl', 'demo', 'demourl', 'website'],
};

export const normalizeHeader = (header: string): string => header.trim().toLowerCase().replace(/[\s_-]/g, '');

export function rosterDelimiter(csv: string) {
  const header = csv.split(/\r?\n/, 1)[0] ?? '';
  return [',', '\t', ';', '|'].find(separator => header.includes(separator)) ?? ',';
}

export const ROSTER_WARNING = "This file doesn't look like a hackathon team or student roster CSV.";

export type RosterMapping = Partial<Record<RosterField, string>>;

export function detectRoster(headers: string[]): RosterMapping {
  const mapping: RosterMapping = {};
  const index = new Map(headers.map(h => [normalizeHeader(h), h]));
  for (const key of Object.keys(rosterAliases) as RosterField[]) {
    const header = rosterAliases[key].map(alias => index.get(alias)).find(Boolean);
    if (header) mapping[key] = header;
  }
  const generic = index.get('name');
  const individual = index.get('studentname') ?? index.get('participantname') ?? index.get('fullname');
  const genericParticipant = index.has('studentid') || index.has('participantid') || index.has('role') || index.has('college');
  const group = mapping.name ?? (individual || genericParticipant ? undefined : generic);
  const members = memberColumns(headers).filter(h => h !== group);
  if (group) mapping.name = group;
  if (members[0]) mapping.members = individual ?? members[0];
  else delete mapping.members;
  if (mapping.projectTitle === group) delete mapping.projectTitle;
  if (!mapping.name && (mapping.members || mapping.leaderName)) {
    mapping.name = mapping.tableNumber ?? mapping.members ?? mapping.leaderName!;
  }
  return mapping;
}

export function rosterMemberHeaders(headers: string[], mapping: RosterMapping) {
  if (!mapping.members) return [];
  const columns = memberColumns(headers, mapping.members);
  return columns.filter(h => h !== mapping.name || h === mapping.members);
}

// A registration email belongs to the student. Only a designated lead supplies team contact data.
export function rosterContact(headers: string[], mapping: RosterMapping, get: (header: string) => string) {
  const role = headers.find(h => ['role','teamrole'].includes(normalizeHeader(h)));
  const lead = !!role && /^(?:team ?)?(?:lead|leader|captain)$/i.test(get(role));
  const member = mapping.members && normalizeHeader(mapping.members);
  const personal = member && ['studentname','participant','participantname','fullname','membername','name'].includes(member);
  const email = mapping.leaderEmail;
  return {
    leaderName: (mapping.leaderName && get(mapping.leaderName)) || (lead && mapping.members ? get(mapping.members) : ''),
    leaderEmail: email && !(personal && normalizeHeader(email) === 'email' && !lead) ? get(email).toLowerCase() : '',
  };
}

export type ReservedTable = { tableNumber: string; name?: string; archived?: boolean };
type ImportRow = TeamMetadata & { name: string; tableNumber: string; leaderEmail: string };

export function assignRosterTables(rows: ImportRow[], existing: ReservedTable[] = []) {
  const used = new Set<string>();
  const byName = new Map<string,string>();
  const reserve = (label: string) => {
    used.add(label.toLowerCase());
    const number = /^(?:t-?)?(\d+)$/i.exec(label);
    if (number) used.add('t-' + String(Number(number[1])).padStart(2,'0'));
  };
  for (const t of existing) {
    reserve(t.tableNumber);
    if (t.name && !t.archived) {
      const key = t.name.trim().toLowerCase();
      byName.set(key, byName.has(key) ? '' : t.tableNumber);
    }
  }
  for (const row of rows) if (row.tableNumber) {
    reserve(row.tableNumber);
    byName.set(row.name.toLowerCase(), row.tableNumber);
  }
  let next = existing.filter(t => !t.archived).length + 1;
  const generated: string[] = [];
  const teams = rows.map(row => {
    if (row.tableNumber) return row;
    const known = byName.get(row.name.toLowerCase());
    if (known) return { ...row, tableNumber: known };
    let tableNumber: string;
    do { tableNumber = 'T-' + String(next++).padStart(2,'0'); } while (used.has(tableNumber.toLowerCase()));
    generated.push(tableNumber);
    return { ...row, tableNumber };
  });
  return { teams, generated };
}

export function groupImportRows(rows: ImportRow[]) {
  const groups = new Map<string, ImportRow>();
  const names = new Map<string, string[]>();
  for (const [i,row] of rows.entries()) {
    const key = row.name.trim().toLowerCase();
    const group = groups.get(key);
    if (!group) {
      groups.set(key, { ...row });
      names.set(key, [...(row.members ?? [])]);
    } else {
      if (row.tableNumber && group.tableNumber && row.tableNumber.toLowerCase() !== group.tableNumber.toLowerCase())
        throw new Error('Row ' + (i + 2) + ': conflicting tables for ' + row.name + '.');
      group.tableNumber ||= row.tableNumber;
      group.leaderEmail ||= row.leaderEmail;
      for (const field of teamTextFields) if (!group[field] && row[field]) group[field] = row[field];
      for (const name of row.members ?? []) names.get(key)!.push(name);
    }
  }
  for (const [key, group] of groups) {
    const members = teamMembers(names.get(key), group.leaderName);
    if (members) group.members = members;
  }
  return [...groups.values()];
}
