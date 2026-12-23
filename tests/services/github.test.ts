import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
    fetchGitHubUser,
    fetchGitHubEmails,
    checkRepositoryExists,
    ensureForkedRepository,
} from '@/client/services/github';

/**
 * GitHub API Client Service Module (GitHub REST Client) Unit Tests
 *
 * Core Objectives:
 * Verify GitHub PAT validation standards and interaction contracts.
 *
 * Key Validations:
 * 1. Strictly use modern Bearer authorization headers and auto-clean tokens (strip leading/trailing whitespace).
 * 2. Prioritize primary and verified admin emails when multiple emails exist.
 * 3. Fault-tolerant repository existence detection.
 */

describe('GitHub Service REST Client', () => {
    beforeEach(() => {
        vi.restoreAllMocks();
    });

    /**
     * Case 01: User Profile Retrieval & Token Sanitization
     * Objective: Verify automatic trimming of surrounding whitespace and Bearer auth header attachment.
     */
    it('should clean token and fetch user profile with modern Bearer authorization header', async () => {
        let capturedAuthHeader = '';
        vi.spyOn(globalThis, 'fetch').mockImplementationOnce(async (_url, init) => {
            const headers = init?.headers as Record<string, string>;
            capturedAuthHeader = headers?.['Authorization'] || '';
            return new Response(
                JSON.stringify({
                    login: 'test-admin',
                    avatar_url: 'https://avatars.githubusercontent.com/u/12345',
                    email: 'admin@nodeauth.io',
                }),
                { status: 200 }
            );
        });

        // Pass token with leading/trailing whitespace intentionally
        const user = await fetchGitHubUser('  ghp_token_with_spaces\n ');

        expect(capturedAuthHeader).toBe('Bearer ghp_token_with_spaces');
        expect(user.login).toBe('test-admin');
        expect(user.email).toBe('admin@nodeauth.io');
    });

    /**
     * Case 02: Smart Email Resolution (Primary & Verified Priority)
     */
    it('should resolve primary and verified email from emails list', async () => {
        vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
            new Response(
                JSON.stringify([
                    { email: 'noreply@github.com', primary: false, verified: true },
                    { email: 'primary_verified@nodeauth.io', primary: true, verified: true },
                    { email: 'unverified@example.com', primary: false, verified: false },
                ]),
                { status: 200 }
            )
        );

        const email = await fetchGitHubEmails('ghp_test_token');
        expect(email).toBe('primary_verified@nodeauth.io');
    });

    /**
     * Case 03: Check Repository Existence
     */
    it('should return boolean based on repository existence', async () => {
        // Exists (200)
        vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(null, { status: 200 }));
        const exists = await checkRepositoryExists('nodeauth', 'nodeauth-byos', 'ghp_token');
        expect(exists).toBe(true);

        // Non-existent (404)
        vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(null, { status: 404 }));
        const notExists = await checkRepositoryExists('nodeauth', 'non-existent-repo', 'ghp_token');
        expect(notExists).toBe(false);
    });

    /**
     * Case 04: Idempotent Auto-Fork (reuses existing repo without calling POST /forks)
     */
    it('should reuse existing nodeauth-byos repository without triggering fork', async () => {
        const fetchSpy = vi
            .spyOn(globalThis, 'fetch')
            .mockResolvedValueOnce(new Response(null, { status: 200 }));

        const result = await ensureForkedRepository('octocat', 'ghp_token');
        expect(result.status).toBe('existing');
        expect(result.repoFullName).toBe('octocat/nodeauth-byos');
        expect(fetchSpy).toHaveBeenCalledTimes(1);
    });

    /**
     * Case 05: Auto-Fork triggers POST /forks and polls until repository is ready
     */
    it('should fork nodeauth-byos and poll until visible when missing', async () => {
        vi.spyOn(globalThis, 'fetch')
            .mockResolvedValueOnce(new Response(null, { status: 404 })) // initial check
            .mockResolvedValueOnce(
                new Response(
                    JSON.stringify({
                        full_name: 'octocat/nodeauth-byos',
                        html_url: 'https://github.com/octocat/nodeauth-byos',
                    }),
                    { status: 202 }
                )
            ) // POST /forks
            .mockResolvedValueOnce(new Response(null, { status: 200 })); // poll check succeeds

        const result = await ensureForkedRepository('octocat', 'ghp_token', {
            pollAttempts: 2,
            pollIntervalMs: 1,
        });
        expect(result.status).toBe('forked');
        expect(result.repoUrl).toBe('https://github.com/octocat/nodeauth-byos');
    });

    /**
     * Case 06: Graceful fallback when token lacks permission to fork (403)
     */
    it('should return failed status cleanly when fork API returns 403', async () => {
        vi.spyOn(globalThis, 'fetch')
            .mockResolvedValueOnce(new Response(null, { status: 404 }))
            .mockResolvedValueOnce(
                new Response(
                    JSON.stringify({ message: 'Resource not accessible by personal access token' }),
                    { status: 403 }
                )
            );

        const result = await ensureForkedRepository('octocat', 'ghp_limited', {
            pollAttempts: 1,
            pollIntervalMs: 1,
        });
        expect(result.status).toBe('failed');
        expect(result.error).toContain('not accessible');
    });
});
