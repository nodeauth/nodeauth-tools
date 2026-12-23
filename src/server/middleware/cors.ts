import { cors } from 'hono/cors';
import type { MiddlewareHandler } from 'hono';

const ALLOWED_ORIGIN_PATTERNS = [
    /^https:\/\/tools\.nodeauth\.io$/,
    /^http:\/\/localhost(:\d+)?$/,
    /^http:\/\/127\.0\.0\.1(:\d+)?$/,
];

export const corsMiddleware = (): MiddlewareHandler => {
    return async (c, next) => {
        const configuredOrigin = (c.env as any)?.ALLOWED_ORIGIN;
        return cors({
            origin: (requestOrigin) => {
                if (!requestOrigin) return '';
                if (configuredOrigin && requestOrigin === configuredOrigin) {
                    return requestOrigin;
                }
                if (ALLOWED_ORIGIN_PATTERNS.some((pattern) => pattern.test(requestOrigin))) {
                    return requestOrigin;
                }
                return '';
            },
            allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
            allowHeaders: ['Content-Type', 'Authorization', 'x-cf-token'],
            maxAge: 86400,
        })(c, next);
    };
};
