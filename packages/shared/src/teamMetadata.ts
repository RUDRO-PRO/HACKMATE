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
  const recognized = headers.filter((header) => rosterAliases.members.includes(normalizeHeader(header)));
  return mapped && !recognized.includes(mapped) ? [mapped] : recognized;
}

export function memberCellNames(header: string, value: string): string[] {
  return /^member[1-6]$/.test(normalizeHeader(header)) ? [value] : value.split(/[,;|\n]/);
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
  leaderName: ['leadername', 'teamleadname', 'leader', 'contactname'],
  members: ['members', 'teammembers', 'membernames', 'participants', 'member1', 'member2', 'member3', 'member4', 'member5', 'member6'],
  projectTitle: ['projecttitle', 'project', 'projectname'],
  problemStatement: ['problemstatement', 'problem', 'ps', 'challenge', 'statement', 'themedescription'],
  track: ['track', 'category'],
  githubUrl: ['githuburl', 'github', 'repository', 'repo'],
  liveUrl: ['liveurl', 'demo', 'demourl', 'website'],
};

export const normalizeHeader = (header: string): string => header.trim().toLowerCase().replace(/[ _-]/g, '');
