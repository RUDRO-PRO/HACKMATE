export const POSITIVE_CHIPS = ['Clean UI', 'Strong Pitch', 'Live Demo'] as const;
export const NEGATIVE_CHIPS = ['Backend Crashed', 'Not Deployed', 'Weak Pitch'] as const;

export const CERTIFICATE_FIELD_KEYS = [
  'participantName', 'teamName', 'eventName', 'rank', 'projectTitle', 'problemStatement', 'track', 'date', 'award', 'verificationId', 'qr',
] as const;

export const CERTIFICATE_FIELD_LABELS: Record<typeof CERTIFICATE_FIELD_KEYS[number], string> = {
  participantName: 'Participant Name',
  teamName: 'Team Name',
  eventName: 'Event Name',
  rank: 'Rank / Percentile',
  projectTitle: 'Project Title',
  problemStatement: 'Problem Statement',
  track: 'Track',
  date: 'Event Date', award: 'Award / Category', verificationId: 'Verification ID', qr: 'Verification QR Code',
};

export function defaultCertificateFields(baseWidth = 1600) {
  const scale = Math.max(0.6, Math.min(2.5, baseWidth / 1600));
  const px = (v: number) => Math.round(v * scale);
  const fields = [
    { key: 'eventName', enabled: false, xPercent: 50, yPercent: 28, fontSize: px(32), color: '#111111', align: 'center', fontWeight: 'bold' },
    { key: 'participantName', enabled: true, xPercent: 50, yPercent: 50, fontSize: px(64), color: '#111111', align: 'center', fontWeight: 'bold' },
    { key: 'teamName', enabled: false, xPercent: 50, yPercent: 58, fontSize: px(34), color: '#333333', align: 'center', fontWeight: 'normal' },
    { key: 'projectTitle', enabled: false, xPercent: 50, yPercent: 66, fontSize: px(28), color: '#444444', align: 'center', fontWeight: 'normal' },
    { key: 'problemStatement', enabled: false, xPercent: 50, yPercent: 70, fontSize: px(24), color: '#444444', align: 'center', fontWeight: 'normal' },
    { key: 'track', enabled: false, xPercent: 50, yPercent: 62, fontSize: px(24), color: '#444444', align: 'center', fontWeight: 'normal' },
    { key: 'rank', enabled: false, xPercent: 50, yPercent: 74, fontSize: px(28), color: '#111111', align: 'center', fontWeight: 'bold' },
    { key: 'award', enabled: false, xPercent: 50, yPercent: 37, fontSize: px(36), color: '#111111', align: 'center', fontWeight: 'bold' },
    { key: 'verificationId', enabled: false, xPercent: 50, yPercent: 93, fontSize: px(18), color: '#111111', align: 'center', fontWeight: 'normal' },
    { key: 'qr', enabled: false, xPercent: 88, yPercent: 84, fontSize: px(18), color: '#111111', align: 'center', fontWeight: 'normal' },
    { key: 'date', enabled: false, xPercent: 50, yPercent: 83, fontSize: px(24), color: '#555555', align: 'center', fontWeight: 'normal' },
  ] as const;
  return fields.map(f => ({ ...f, widthPercent: f.key === 'qr' ? 14 : 74,
    heightPercent: f.key === 'qr' ? 20 : f.key === 'participantName' ? 12 : 7,
    maxFontSize: f.fontSize, minFontSize: Math.max(6, Math.round(f.fontSize * .45)),
    letterSpacing: 0, italic: false, lineHeight: 1.15, fontFamily: 'Inter' }));
}

export const certificateFonts = {
  Elegant: ['Playfair Display', 'Cormorant Garamond'], Traditional: ['Libre Baskerville', 'Cinzel'],
  Modern: ['Space Grotesk', 'Plus Jakarta Sans', 'Inter', 'Montserrat', 'IBM Plex Mono'], Handwritten: ['Great Vibes', 'Allura'], Professional: ['Roboto', 'Lora'],
};
export function printWarning(width: number, height: number) {
  return Math.max(width,height) < 1500 || Math.min(width,height) < 1050;
}
