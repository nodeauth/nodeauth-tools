import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
    cleanHostname,
    isValidCustomHostname,
    matchZoneForHostname,
    getAccountZones,
    attachWorkerCustomDomain,
    type CFZone,
} from '@/client/services/cloudflare';

/**
 * Cloudflare Worker Custom Domains Unit Tests
 */
describe('Cloudflare Custom Domains & Zone Resolution', () => {
    beforeEach(() => {
        vi.restoreAllMocks();
    });

    describe('cleanHostname', () => {
        it('should strip protocols, paths, ports and trailing slashes', () => {
            expect(cleanHostname('https://auth.example.com/')).toBe('auth.example.com');
            expect(cleanHostname('http://AUTH.Example.COM/oauth/callback')).toBe('auth.example.com');
            expect(cleanHostname('  login.nodeauth.io:443  ')).toBe('login.nodeauth.io');
            expect(cleanHostname('auth.dev.co.uk')).toBe('auth.dev.co.uk');
        });

        it('should strip query strings and hash anchors', () => {
            expect(cleanHostname('https://auth.example.com?query=123')).toBe('auth.example.com');
            expect(cleanHostname('https://auth.example.com#section')).toBe('auth.example.com');
            expect(cleanHostname('auth.example.com:8080?token=xyz#hash')).toBe('auth.example.com');
        });

        it('should handle empty or whitespace input safely', () => {
            expect(cleanHostname('')).toBe('');
            expect(cleanHostname('   ')).toBe('');
        });
    });

    describe('isValidCustomHostname', () => {
        it('should validate standard FQDN domains', () => {
            expect(isValidCustomHostname('auth.example.com')).toBe(true);
            expect(isValidCustomHostname('login.sub.domain.org')).toBe(true);
            expect(isValidCustomHostname('my-auth-123.example.co')).toBe(true);
        });

        it('should reject invalid domains or workers.dev domains', () => {
            expect(isValidCustomHostname('')).toBe(false);
            expect(isValidCustomHostname('localhost')).toBe(false);
            expect(isValidCustomHostname('example')).toBe(false);
            expect(isValidCustomHostname('test.workers.dev')).toBe(false);
            expect(isValidCustomHostname('sub.test.workers.dev')).toBe(false);
            expect(isValidCustomHostname('-invalid.example.com')).toBe(false);
            expect(isValidCustomHostname('invalid-.example.com')).toBe(false);
        });
    });

    describe('matchZoneForHostname (Longest Suffix Match)', () => {
        const mockZones: CFZone[] = [
            { id: 'zone_root', name: 'example.com', status: 'active' },
            { id: 'zone_sub', name: 'sub.example.com', status: 'active' },
            { id: 'zone_other', name: 'nodeauth.io', status: 'active' },
        ];

        it('should match exact root domain zone', () => {
            const matched = matchZoneForHostname('example.com', mockZones);
            expect(matched?.id).toBe('zone_root');
        });

        it('should match parent zone for subdomains', () => {
            const matched = matchZoneForHostname('auth.example.com', mockZones);
            expect(matched?.id).toBe('zone_root');
        });

        it('should prioritize longest suffix zone for deep subdomains', () => {
            const matched = matchZoneForHostname('auth.sub.example.com', mockZones);
            expect(matched?.id).toBe('zone_sub');
        });

        it('should return null when domain is not in zones list', () => {
            const matched = matchZoneForHostname('auth.google.com', mockZones);
            expect(matched).toBeNull();
        });

        it('should return null on empty input or empty zones', () => {
            expect(matchZoneForHostname('', mockZones)).toBeNull();
            expect(matchZoneForHostname('auth.example.com', [])).toBeNull();
        });
    });

    describe('getAccountZones API', () => {
        it('should fetch and return active zones list', async () => {
            const mockZones = [
                { id: 'z1', name: 'example.com', status: 'active' },
            ];

            vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
                new Response(JSON.stringify({ success: true, result: mockZones }), { status: 200 })
            );

            const zones = await getAccountZones('cf_token', 'acc_123');
            expect(zones.length).toBe(1);
            expect(zones[0].id).toBe('z1');
        });

        it('should throw clear error when token lacks Zone: Read permission', async () => {
            vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
                new Response(
                    JSON.stringify({
                        success: false,
                        errors: [{ message: 'Actor does not have permission to view zones' }],
                    }),
                    { status: 403 }
                )
            );

            await expect(getAccountZones('cf_token', 'acc_123')).rejects.toThrow(
                'Zone: Read'
            );
        });

        it('should not perform cross-account fallback when account has no zones', async () => {
            const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
                new Response(JSON.stringify({ success: true, result: [] }), { status: 200 })
            );

            const zones = await getAccountZones('cf_token', 'acc_123');
            expect(zones).toEqual([]);
            expect(fetchSpy).toHaveBeenCalledTimes(1);
        });
    });

    describe('attachWorkerCustomDomain API', () => {
        it('should send PUT request with correct payload and return result', async () => {
            let capturedUrl = '';
            let capturedBody: any;

            vi.spyOn(globalThis, 'fetch').mockImplementationOnce(async (url, init) => {
                capturedUrl = String(url);
                capturedBody = JSON.parse(String(init?.body));
                return new Response(
                    JSON.stringify({
                        success: true,
                        result: {
                            id: 'domain_id_1',
                            hostname: 'auth.example.com',
                            status: 'active',
                        },
                    }),
                    { status: 200 }
                );
            });

            const res = await attachWorkerCustomDomain('acc_123', 'cf_token', {
                zoneId: 'z1',
                hostname: 'https://AUTH.example.com/',
                service: 'nodeauth-byos',
            });

            expect(capturedUrl).toContain('/accounts/acc_123/workers/domains');
            expect(capturedBody.hostname).toBe('auth.example.com');
            expect(capturedBody.zone_id).toBe('z1');
            expect(capturedBody.service).toBe('nodeauth-byos');
            expect(capturedBody.environment).toBe('production');
            expect(res.id).toBe('domain_id_1');
        });

        it('should throw friendly conflict error when hostname has DNS conflict (409)', async () => {
            vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
                new Response(
                    JSON.stringify({
                        success: false,
                        errors: [{ message: 'A DNS record already exists with this hostname' }],
                    }),
                    { status: 409 }
                )
            );

            await expect(
                attachWorkerCustomDomain('acc_123', 'cf_token', {
                    zoneId: 'z1',
                    hostname: 'auth.example.com',
                    service: 'nodeauth-byos',
                })
            ).rejects.toThrow('binding conflict');
        });
    });
});
