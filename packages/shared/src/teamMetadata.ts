export const teamTextFields = ['problemStatement', 'projectTitle', 'track', 'leaderName', 'githubUrl', 'liveUrl'] as const;
type TeamTextField = typeof teamTextFields[number];

export type TeamMetadata = Partial<Record<TeamTextField, string>> & { members?: string[] };
export type TeamMetadataInput = Partial<Record<TeamTextField, string | null | undefined>> & {
  members?: string | readonly string[] | null | undefined;
};

export function teamText(value: string | null | undefined): string | undefined {
  return value?.trim() || undefined;
}

export function teamMembers(value: TeamMetadataInput['members']): string[] | undefined {
  const entries = typeof value === 'string' ? value.split(/[;|]/) : value;
  const names = entries?.map((name) => name.trim()).filter(Boolean);
  return names?.length ? names : undefined;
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
  tableNumber: ['tablenumber', 'table', 'tableno', 'room', 'roomnumber', 'roomtable', 'location', 'desk', 'booth'],
  leaderEmail: ['leaderemail', 'email', 'teamemail', 'contact'],
  leaderName: ['leadername', 'leader', 'contactname'],
  members: ['members', 'teammembers'],
  projectTitle: ['projecttitle', 'project', 'projectname'],
  problemStatement: ['problemstatement', 'problem', 'ps', 'challenge', 'statement', 'themedescription'],
  track: ['track', 'category'],
  githubUrl: ['githuburl', 'github', 'repository', 'repo'],
  liveUrl: ['liveurl', 'demo', 'demourl', 'website'],
};

export const normalizeHeader = (header: string): string => header.trim().toLowerCase().replace(/[ _-]/g, '');
