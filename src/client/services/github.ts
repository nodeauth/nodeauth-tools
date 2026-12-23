import type { GitHubUser, GitHubEmail } from '@/shared/types';

export const OFFICIAL_GITHUB_OWNER = 'nodeauth';
export const TARGET_REPO_NAME = 'nodeauth-byos';

export type RepoSyncStatus = 'existing' | 'forked' | 'pending' | 'failed';

export interface ForkRepoResult {
    status: RepoSyncStatus;
    repoFullName: string;
    repoUrl: string;
    error?: string;
}

export async function fetchGitHubUser(token: string): Promise<GitHubUser> {
    const res = await fetch('https://api.github.com/user', {
        headers: {
            Authorization: `Bearer ${token.trim()}`,
            Accept: 'application/vnd.github+json',
        },
    });
    if (!res.ok) {
        const err: any = await res.json().catch(() => ({}));
        throw new Error(`GitHub PAT verification failed: ${err.message || res.statusText}`);
    }
    return res.json();
}

export async function fetchGitHubEmails(token: string): Promise<string> {
    const cleanToken = token.trim();
    try {
        const emailsRes = await fetch('https://api.github.com/user/emails', {
            headers: {
                Authorization: `Bearer ${cleanToken}`,
                Accept: 'application/vnd.github+json',
            },
        });
        if (emailsRes.ok) {
            const emails: GitHubEmail[] = await emailsRes.json();
            const primary =
                emails.find((e) => e.primary && e.verified) ||
                emails.find((e) => e.verified) ||
                emails[0];
            return primary?.email || '';
        }
    } catch (err) {
        console.warn('Failed to fetch user emails:', err);
    }
    return '';
}

export async function checkRepositoryExists(user: string, repo: string, token: string): Promise<boolean> {
    const cleanToken = token.trim();
    try {
        const checkRes = await fetch(
            `https://api.github.com/repos/${encodeURIComponent(user)}/${encodeURIComponent(repo)}`,
            {
                headers: {
                    Authorization: `Bearer ${cleanToken}`,
                    Accept: 'application/vnd.github+json',
                },
            }
        );
        return checkRes.ok;
    } catch {
        return false;
    }
}

function delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Idempotently ensure `@{user}/nodeauth-byos` exists on the user's GitHub account.
 * Reuses an existing repository if present; otherwise triggers GitHub Fork API (202 Accepted)
 * and briefly polls until the repository becomes visible.
 */
export async function ensureForkedRepository(
    user: string,
    token: string,
    options: { pollAttempts?: number; pollIntervalMs?: number } = {}
): Promise<ForkRepoResult> {
    const cleanToken = token.trim();
    const repoFullName = `${user}/${TARGET_REPO_NAME}`;
    const repoUrl = `https://github.com/${encodeURIComponent(user)}/${TARGET_REPO_NAME}`;

    // 1. Idempotent reuse if already forked
    const alreadyExists = await checkRepositoryExists(user, TARGET_REPO_NAME, cleanToken);
    if (alreadyExists) {
        return { status: 'existing', repoFullName, repoUrl };
    }

    // 2. Trigger GitHub Fork API
    try {
        const forkRes = await fetch(
            `https://api.github.com/repos/${OFFICIAL_GITHUB_OWNER}/${TARGET_REPO_NAME}/forks`,
            {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${cleanToken}`,
                    Accept: 'application/vnd.github+json',
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({ default_branch_only: true }),
            }
        );

        if (!forkRes.ok) {
            const errBody: any = await forkRes.json().catch(() => ({}));
            return {
                status: 'failed',
                repoFullName,
                repoUrl,
                error: errBody.message || forkRes.statusText || `HTTP ${forkRes.status}`,
            };
        }

        const forkData: any = await forkRes.json().catch(() => ({}));
        const resolvedFullName = forkData.full_name || repoFullName;
        const resolvedUrl = forkData.html_url || repoUrl;

        // 3. Short polling because GitHub forks asynchronously (202 Accepted)
        const pollAttempts = options.pollAttempts ?? 4;
        const pollIntervalMs = options.pollIntervalMs ?? 1500;

        for (let i = 0; i < pollAttempts; i++) {
            await delay(pollIntervalMs);
            const ready = await checkRepositoryExists(user, TARGET_REPO_NAME, cleanToken);
            if (ready) {
                return { status: 'forked', repoFullName: resolvedFullName, repoUrl: resolvedUrl };
            }
        }

        return { status: 'pending', repoFullName: resolvedFullName, repoUrl: resolvedUrl };
    } catch (err: any) {
        return {
            status: 'failed',
            repoFullName,
            repoUrl,
            error: err?.message || 'Network error while forking repository',
        };
    }
}
