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
    if (rule === 'keep' || (rule === 'auto' && /^((additional)?member\d+(name)?|participant|participantname|membername|fullname)$/.test(normalizeHeader(header)))) return [part];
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
  name: ['name', 'team', 'teamname', 'squad'],
  tableNumber: ['tablenumber', 'teamid', 'table', 'tableno', 'room', 'roomnumber', 'roomtable', 'location', 'desk', 'booth'],
  leaderEmail: ['leaderemail', 'email', 'teamemail', 'contact'],
  leaderName: ['teamleader', 'teamleadername', 'teamlead', 'leadername', 'teamleadname', 'leader', 'contactname'],
  members: ['participant', 'participantname', 'membername', 'fullname', 'additionalmembers', 'additionalmember', 'members', 'teammembers', 'membernames', 'participants', 'member1', 'member2', 'member3', 'member4', 'member5', 'member6'],
  projectTitle: ['projecttitle', 'project', 'projectname'],
  problemStatement: ['problemstatement', 'problem', 'ps', 'challenge', 'statement', 'themedescription'],
  track: ['track', 'category'],
  githubUrl: ['githuburl', 'github', 'repository', 'repo'],
  liveUrl: ['liveurl', 'demo', 'demourl', 'website'],
};

export const normalizeHeader = (header: string): string => header.trim().toLowerCase().replace(/[ _-]/g, '');
