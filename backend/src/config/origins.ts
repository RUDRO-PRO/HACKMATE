const normalize = (value: string) => value.trim().replace(/\/+$/, '');
const deployed = 'https://hackmate-tech.vercel.app';
const configured = normalize(process.env.FRONTEND_URL ?? '');
export const frontendOrigin = /^https?:\/\/[^/?#\s@]+$/.test(configured) && URL.canParse(configured)
  ? new URL(configured).origin : deployed;
export const allowedOrigins = new Set([
  deployed, 'http://localhost:3000', frontendOrigin,
  ...(process.env.CORS_ORIGINS ?? process.env.CERTIFICATE_PUBLIC_ORIGIN ?? '').split(',').map(normalize).filter(Boolean),
]);
