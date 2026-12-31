import type { Request, RequestHandler } from 'express';
import jwt from 'jsonwebtoken';
import { model } from 'mongoose';
import { z } from 'zod';


export const objectId = z.string().regex(/^[a-fA-F0-9]{24}$/).transform((id) => id.toLowerCase());
export const email = z.email().max(254).transform((value) => value.toLowerCase());
export const httpUrl = z.url({ protocol: /^https?$/ }).max(2048);
export const rubricId = z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/)
  .refine((id) => !['__proto__', 'prototype', 'constructor'].includes(id), 'Reserved rubric ID');
const commonClaims = { sub: objectId, iat: z.number(), exp: z.number(), iss: z.literal('hackmate-api'), aud: z.literal('hackmate') };
const claimsSchema = z.discriminatedUnion('role', [
  z.object({ ...commonClaims, role: z.literal('organizer'), authVersion: z.number().int().nonnegative().default(0) }).strict(),
  z.object({ ...commonClaims, role: z.literal('judge'), hackathonId: objectId, judgeId: objectId.optional(), staffVersion: z.number().int().nonnegative().optional(), name: z.string().optional(), email: email.optional() }).strict(),
  z.object({ ...commonClaims, role: z.literal('mentor'), hackathonId: objectId, judgeId: objectId.optional(), staffVersion: z.number().int().nonnegative().optional(), name: z.string().optional(), email: email.optional() }).strict(),
  z.object({ ...commonClaims, role: z.literal('team'), teamId: objectId, teamVersion:z.number().int().nonnegative().optional() }).strict(),
]);
export type AuthClaims = z.infer<typeof claimsSchema>;

declare global {
  namespace Express {
    interface Request {
      auth?: AuthClaims;
    }
  }
}

export class ApiError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
  }
}

export function jwtSecret(): string {
  return z.string().min(32).parse(process.env.JWT_SECRET);
}

export function signToken(payload: { role: 'organizer'; sub: string; authVersion: number } | { role: 'judge' | 'mentor'; sub: string; hackathonId: string; judgeId?: string; staffVersion?: number; name?: string; email?: string } | { role: 'team'; sub: string; teamId: string; teamVersion?:number }): string {
  return jwt.sign(payload, jwtSecret(), { algorithm: 'HS256', expiresIn: '12h', issuer: 'hackmate-api', audience: 'hackmate' });
}

export const authenticate: RequestHandler = async (req, res, next) => {
  const header = z.string().regex(/^Bearer \S+$/).safeParse(req.headers.authorization);
  if (!header.success) throw new ApiError(401, 'A Bearer token is required');
  try {
    req.auth = claimsSchema.parse(jwt.verify(header.data.slice(7), jwtSecret(), {
      algorithms: ['HS256'], issuer: 'hackmate-api', audience: 'hackmate',
    }));
    if ((req.auth.role === 'judge' || req.auth.role === 'mentor') && req.auth.judgeId && req.auth.judgeId !== req.auth.sub) throw new Error('Invalid staff scope');
    if (req.auth.role === 'team' && req.auth.sub !== req.auth.teamId) throw new Error('Invalid scope');
  } catch {
    throw new ApiError(401, 'Invalid or expired token');
  }
  if (req.auth.role === 'organizer') {
    // Resolve the model registered by auth.routes without importing the router here.
    const current = await model('Organizer').exists({
      _id: req.auth.sub,
      $expr: { $eq: [{ $ifNull: ['$authVersion', 0] }, req.auth.authVersion] },
    });
    if (!current) {
      res.set('X-Session-Invalid', '1').set('Access-Control-Expose-Headers', 'X-Session-Invalid');
      throw new ApiError(403, 'Sign in again');
    }
  }
  next();
};

export function requireRole(...roles: AuthClaims['role'][]): RequestHandler {
  return (req, _res, next) => {
    if (!req.auth) throw new ApiError(401, 'Authentication required');
    if (!roles.includes(req.auth.role)) throw new ApiError(403, 'Forbidden');
    next();
  };
}

export function validateRequest<B extends z.ZodType, P extends z.ZodType = z.ZodObject<Record<string, never>>, Q extends z.ZodType = z.ZodObject<Record<string, never>>>(
  req: Request, body: B, params?: P, query?: Q,
): { body: z.output<B>; params: z.output<P>; query: z.output<Q> } {
  const empty = z.object({}).strict();
  return {
    body: body.parse(req.body ?? {}),
    params: (params ?? empty).parse(req.params) as z.output<P>,
    query: (query ?? empty).parse(req.query) as z.output<Q>,
  };
}
