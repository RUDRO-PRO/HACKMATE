export const POSITIVE_CHIPS = ['Clean UI', 'Strong Pitch', 'Live Demo'] as const;
export const NEGATIVE_CHIPS = ['Backend Crashed', 'Not Deployed', 'Weak Pitch'] as const;

export const CERTIFICATE_FIELD_KEYS = [
  'participantName', 'teamName', 'eventName', 'rank', 'projectTitle', 'problemStatement', 'track', 'date',
] as const;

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
    { key: 'date', enabled: false, xPercent: 50, yPercent: 83, fontSize: px(24), color: '#555555', align: 'center', fontWeight: 'normal' },
  ] as const;
  return [...fields];
}
