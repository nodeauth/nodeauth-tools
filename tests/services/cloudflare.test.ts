import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
    verifyCloudflareAccounts,
    findOrCreateD1Database,
    bindD1ToWorker,
    enableWorkerSubdomain,
    listWorkerSecrets,
    putWorkerSecret,
    queryWorkersSubdomain,
    listWorkerScripts,
    checkWorkerScriptExists,
    detectDeployedWorker,
} from '@/client/services/cloudflare';

/**
 * Cloudflare Service API Client Unit Tests
 *
 * Core Objectives:
 * Verify the interaction contract between the wizard and Cloudflare REST API proxy layer,
 * including account discovery, D1 database creation/reuse, secret injection, and workers.dev route activation.
 *
 * Key Verification Points:
 * 1. Account verification and primary account deduction.
 * 2. enableWorkerSubdomain error handling and status code parsing.
 * 3. Secret injection payload structure alignment (type: secret_text).
 */

describe('Cloudflare Service API Client', () => {
    beforeEach(() => {
        vi.restoreAllMocks();
    });

    /**
     * Case 01: Deduce primary Cloudflare account
     * Target: Automatically extract primary account id and name when a valid account list is returned.
     */
    it('should verify Cloudflare account list and select primary account', async () => {
        const mockAccounts = [
            { id: 'acc_primary_123', name: 'Primary Account' },
            { id: 'acc_secondary_456', name: 'Secondary Account' },
        ];

        vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
            new Response(JSON.stringify({ success: true, result: mockAccounts }), { status: 200 })
        );

        // Automatically deduce primary account by default
        const primary = await verifyCloudflareAccounts('cf_token_valid');
        expect(primary.id).toBe('acc_primary_123');
        expect(primary.name).toBe('Primary Account');
    });

    /**
     * Case 02: Throw descriptive error when token has insufficient permissions or account list is empty
     */
    it('should throw an error when Cloudflare token has insufficient permissions', async () => {
        vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
            new Response(
                JSON.stringify({
                    success: false,
                    errors: [{ message: 'Authentication error' }],
                }),
                { status: 401 }
            )
        );

        await expect(verifyCloudflareAccounts('invalid_token')).rejects.toThrow('Authentication error');
    });

    /**
     * Case 03: D1 database reuse or on-demand creation
     * Target: Reuse existing database if found with same name; otherwise trigger POST creation.
     */
    it('should reuse existing D1 database or create a new one', async () => {
        // Scenario A: Database already exists
        vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
            new Response(
                JSON.stringify({
                    success: true,
                    result: [{ uuid: 'd1_existing_uuid', name: 'nodeauth-db' }],
                }),
                { status: 200 }
            )
        );

        const resExisting = await findOrCreateD1Database('acc_123', 'token_123', 'nodeauth-db');
        expect(resExisting.uuid).toBe('d1_existing_uuid');
        expect(resExisting.created).toBe(false);

        // Scenario B: Database does not exist, trigger creation
        vi.spyOn(globalThis, 'fetch')
            .mockResolvedValueOnce(
                new Response(JSON.stringify({ success: true, result: [] }), { status: 200 })
            )
            .mockResolvedValueOnce(
                new Response(
                    JSON.stringify({
                        success: true,
                        result: { uuid: 'd1_new_created_uuid', name: 'nodeauth-db' },
                    }),
                    { status: 200 }
                )
            );

        const resNew = await findOrCreateD1Database('acc_123', 'token_123', 'nodeauth-db');
        expect(resNew.uuid).toBe('d1_new_created_uuid');
        expect(resNew.created).toBe(true);
    });

    /**
     * Case 04: enableWorkerSubdomain captures HTTP error status codes
     * Target: Ensure non-2xx responses (e.g. 403 or 400) throw descriptive errors with status codes.
     */
    it('should throw descriptive error when enableWorkerSubdomain receives HTTP error', async () => {
        vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
            new Response(
                JSON.stringify({
                    success: false,
                    errors: [{ message: 'Subdomain routing permission denied' }],
                }),
                { status: 403, statusText: 'Forbidden' }
            )
        );

        await expect(enableWorkerSubdomain('acc_123', 'token_123', 'nodeauth-byos')).rejects.toThrow(
            'Failed to enable workers.dev route (403): Subdomain routing permission denied'
        );
    });

    /**
     * Case 05: listWorkerSecrets queries existing secret names
     */
    it('should list existing secret names from Worker', async () => {
        vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
            new Response(
                JSON.stringify({
                    success: true,
                    result: [
                        { name: 'ENCRYPTION_KEY', type: 'secret_text' },
                        { name: 'JWT_SECRET', type: 'secret_text' },
                        { name: 'OAUTH_ALLOWED_USERS', type: 'secret_text' },
                    ],
                }),
                { status: 200 }
            )
        );

        const secrets = await listWorkerSecrets('acc_123', 'token_123', 'my-worker');
        expect(secrets).toEqual(['ENCRYPTION_KEY', 'JWT_SECRET', 'OAUTH_ALLOWED_USERS']);
    });

    /**
     * Case 06: putWorkerSecret injects secret into Worker
     */
    it('should send secret_text payload to Cloudflare API', async () => {
        let capturedBody = '';
        vi.spyOn(globalThis, 'fetch').mockImplementationOnce(async (_url, init) => {
            capturedBody = init?.body as string;
            return new Response(JSON.stringify({ success: true }), { status: 200 });
        });

        await putWorkerSecret('acc_123', 'token_123', 'my-worker', 'JWT_SECRET', 'test_secret_value');

        const parsed = JSON.parse(capturedBody);
        expect(parsed.name).toBe('JWT_SECRET');
        expect(parsed.text).toBe('test_secret_value');
        expect(parsed.type).toBe('secret_text');
    });

    /**
     * Case 07: queryWorkersSubdomain extracts and returns subdomain prefix
     */
    it('should return subdomain string from API', async () => {
        vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
            new Response(
                JSON.stringify({
                    success: true,
                    result: { subdomain: 'my-team-zone' },
                }),
                { status: 200 }
            )
        );

        const sub = await queryWorkersSubdomain('acc_123', 'token_123');
        expect(sub).toBe('my-team-zone');
    });

    /**
     * Case 08: listWorkerScripts, checkWorkerScriptExists, and detectDeployedWorker
     * Target: Use lightweight JSON script listing instead of downloading full code bundles.
     */
    it('should list worker scripts and detect candidate without downloading code bundles', async () => {
        const mockScripts = [
            { id: 'random-worker' },
            { id: 'nodeauth-byos' },
        ];

        vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
            new Response(
                JSON.stringify({ success: true, result: mockScripts }),
                { status: 200 }
            )
        );

        const scripts = await listWorkerScripts('acc_123', 'token_123');
        expect(scripts).toEqual(['random-worker', 'nodeauth-byos']);

        const exists = await checkWorkerScriptExists('acc_123', 'token_123', 'nodeauth-byos');
        expect(exists).toBe(true);

        const notExists = await checkWorkerScriptExists('acc_123', 'token_123', 'nonexistent');
        expect(notExists).toBe(false);

        const detected = await detectDeployedWorker('acc_123', 'token_123');
        expect(detected).toBe('nodeauth-byos');
    });

    /**
     * Case 09: bindD1ToWorker propagates API errors instead of failing silently
     */
    it('should throw when bindD1ToWorker API returns an error', async () => {
        vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
            new Response(
                JSON.stringify({
                    success: false,
                    errors: [{ message: 'D1 binding permission denied' }],
                }),
                { status: 403, statusText: 'Forbidden' }
            )
        );

        await expect(
            bindD1ToWorker('acc_123', 'token_123', 'nodeauth-byos', 'd1-uuid-1')
        ).rejects.toThrow('D1 binding permission denied');
    });

    /**
     * Case 10: listWorkerSecrets fails closed to prevent accidental secret rotation
     */
    it('should throw when listWorkerSecrets fails (5xx, success:false, non-array, or network error)', async () => {
        vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
            new Response(
                JSON.stringify({ success: false, errors: [{ message: 'upstream 500' }] }),
                { status: 500, statusText: 'Internal Server Error' }
            )
        );
        await expect(listWorkerSecrets('acc_123', 'token_123', 'nodeauth-byos')).rejects.toThrow(
            'Failed to list Worker secrets [nodeauth-byos] (500): upstream 500'
        );

        vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
            new Response(JSON.stringify({ success: true, result: { invalid: true } }), { status: 200 })
        );
        await expect(listWorkerSecrets('acc_123', 'token_123', 'nodeauth-byos')).rejects.toThrow(
            'Failed to list Worker secrets [nodeauth-byos]'
        );

        vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('network down'));
        await expect(listWorkerSecrets('acc_123', 'token_123', 'nodeauth-byos')).rejects.toThrow(
            'Failed to list Worker secrets [nodeauth-byos]: network down'
        );
    });

    /**
     * Case 11: findOrCreateD1Database fails closed and does not POST create when list call fails
     */
    it('should throw without creating a new D1 database when list call fails', async () => {
        const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
            new Response(
                JSON.stringify({ success: false, errors: [{ message: 'list failed' }] }),
                { status: 500, statusText: 'Internal Server Error' }
            )
        );

        await expect(findOrCreateD1Database('acc_123', 'token_123', 'nodeauth-db')).rejects.toThrow(
            'Failed to list D1 databases (500): list failed'
        );
        expect(fetchSpy).toHaveBeenCalledTimes(1);
    });

    /**
     * Case 12: detectDeployedWorker avoids companion workers and refuses ambiguous multi-match
     */
    it('should ignore companion workers and refuse ambiguous fuzzy matches in detectDeployedWorker', async () => {
        // Companion worker nodeauth-tools must never be selected
        vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
            new Response(
                JSON.stringify({ success: true, result: [{ id: 'nodeauth-tools' }] }),
                { status: 200 }
            )
        );
        expect(await detectDeployedWorker('acc_123', 'token_123')).toBeNull();

        // Ambiguous multiple fuzzy matches must return null instead of picking arbitrarily
        vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
            new Response(
                JSON.stringify({
                    success: true,
                    result: [{ id: 'nodeauth-staging' }, { id: 'nodeauth-prod' }],
                }),
                { status: 200 }
            )
        );
        expect(await detectDeployedWorker('acc_123', 'token_123')).toBeNull();

        // Single unambiguous custom-named Worker is still auto-detected
        vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
            new Response(
                JSON.stringify({
                    success: true,
                    result: [{ id: 'nodeauth-tools' }, { id: 'my-nodeauth-app' }],
                }),
                { status: 200 }
            )
        );
        expect(await detectDeployedWorker('acc_123', 'token_123')).toBe('my-nodeauth-app');
    });
});
