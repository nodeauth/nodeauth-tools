import type { CloudflareProxyResponse } from '@/shared/types';

interface CfFetchOptions {
    method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    body?: unknown;
    signal?: AbortSignal;
}

async function cfFetch<T = unknown>(
    path: string,
    token: string,
    options: CfFetchOptions = {}
): Promise<{ res: Response; data: CloudflareProxyResponse<T> }> {
    const headers: Record<string, string> = {
        'x-cf-token': token.trim(),
    };
    let serializedBody: string | undefined;
    if (options.body !== undefined) {
        headers['Content-Type'] = 'application/json';
        serializedBody = JSON.stringify(options.body);
    }

    const res = await fetch(`/api/cf/proxy/${path}`, {
        method: options.method || 'GET',
        headers,
        body: serializedBody,
        signal: options.signal,
    });

    const data = (await res.json().catch(() => ({ success: false }))) as CloudflareProxyResponse<T>;
    return { res, data };
}

export async function verifyCloudflareAccounts(
    token: string
): Promise<{ id: string; name: string }> {
    const { data } = await cfFetch<Array<{ id: string; name: string }>>('accounts', token);
    if (!data.success || !data.result || data.result.length === 0) {
        throw new Error(
            data.errors?.[0]?.message ||
                'Cloudflare API Token is invalid or missing permissions (requires Account Settings: Read)'
        );
    }

    // Auto-resolve primary account: developers typically have a single account, bind directly
    return data.result[0];
}

export async function findOrCreateD1Database(
    accountId: string,
    token: string,
    dbName: string
): Promise<{ uuid: string; created: boolean }> {
    const d1Path = `accounts/${encodeURIComponent(accountId)}/d1/database`;
    const { res: listRes, data: listData } = await cfFetch<Array<{ uuid: string; name: string }>>(d1Path, token);
    if (!listRes.ok || !listData.success || !Array.isArray(listData.result)) {
        const message = listData.errors?.[0]?.message || listRes.statusText || `HTTP ${listRes.status}`;
        throw new Error(`Failed to list D1 databases (${listRes.status}): ${message}`);
    }

    const existing = listData.result.find((db) => db.name === dbName);

    if (existing) {
        return { uuid: existing.uuid, created: false };
    }

    const { data: createData } = await cfFetch<{ uuid: string; name: string }>(d1Path, token, {
        method: 'POST',
        body: { name: dbName },
    });
    if (!createData.success || !createData.result) {
        throw new Error(
            `Failed to create D1 database: ${createData.errors?.[0]?.message || 'API permissions restricted'}`
        );
    }
    return { uuid: createData.result.uuid, created: true };
}

export async function listWorkerScripts(
    accountId: string,
    token: string,
    signal?: AbortSignal
): Promise<string[]> {
    try {
        const { res, data } = await cfFetch<Array<{ id: string }>>(
            `accounts/${encodeURIComponent(accountId)}/workers/scripts`,
            token,
            { signal }
        );
        if (!res.ok || !data.success || !Array.isArray(data.result)) return [];
        return data.result.map((item) => item.id);
    } catch {
        return [];
    }
}

export async function checkWorkerScriptExists(
    accountId: string,
    token: string,
    scriptName: string
): Promise<boolean> {
    const scriptNames = await listWorkerScripts(accountId, token);
    return scriptNames.includes(scriptName);
}

const EXCLUDED_WORKER_NAMES = new Set([
    'nodeauth-tools',
    'nodeauth-web',
    'nodeauth-wiki',
    'nodeauth-docs',
]);

export async function detectDeployedWorker(
    accountId: string,
    token: string,
    signal?: AbortSignal
): Promise<string | null> {
    try {
        const scriptNames = await listWorkerScripts(accountId, token, signal);
        const candidates = ['nodeauth-byos', 'nodeauth-worker'];
        for (const name of candidates) {
            if (scriptNames.includes(name)) {
                return name;
            }
        }
        // Fuzzy match only when there is a single unambiguous non-companion nodeauth Worker
        const fuzzyMatches = scriptNames.filter((s) => {
            const lower = s.toLowerCase();
            return lower.includes('nodeauth') && !EXCLUDED_WORKER_NAMES.has(lower);
        });
        if (fuzzyMatches.length === 1) {
            return fuzzyMatches[0];
        }
    } catch {
        // non-fatal
    }
    return null;
}

export async function bindD1ToWorker(
    accountId: string,
    token: string,
    scriptName: string,
    d1DatabaseId: string
): Promise<void> {
    const { res, data } = await cfFetch(
        `accounts/${encodeURIComponent(accountId)}/workers/scripts/${encodeURIComponent(scriptName)}/script-settings`,
        token,
        {
            method: 'PATCH',
            body: {
                bindings: [{ type: 'd1', name: 'DB', id: d1DatabaseId }],
            },
        }
    );

    if (!res.ok || data.success === false) {
        const message = data?.errors?.[0]?.message || res.statusText || 'API rejected';
        throw new Error(`Failed to bind D1 database [DB -> ${d1DatabaseId}] to Worker [${scriptName}]: ${message}`);
    }
}

export async function listWorkerSecrets(
    accountId: string,
    token: string,
    scriptName: string
): Promise<string[]> {
    let res: Response;
    let data: CloudflareProxyResponse<Array<{ name: string }>>;
    try {
        ({ res, data } = await cfFetch<Array<{ name: string }>>(
            `accounts/${encodeURIComponent(accountId)}/workers/scripts/${encodeURIComponent(scriptName)}/secrets`,
            token
        ));
    } catch (err: any) {
        throw new Error(
            `Failed to list Worker secrets [${scriptName}]: ${err?.message || 'network error'}`
        );
    }

    if (!res.ok || !data.success || !Array.isArray(data.result)) {
        const message = data.errors?.[0]?.message || res.statusText || `HTTP ${res.status}`;
        throw new Error(`Failed to list Worker secrets [${scriptName}] (${res.status}): ${message}`);
    }

    return data.result.map((s) => s.name);
}

export async function putWorkerSecret(
    accountId: string,
    token: string,
    scriptName: string,
    name: string,
    text: string
): Promise<void> {
    const { data } = await cfFetch(
        `accounts/${encodeURIComponent(accountId)}/workers/scripts/${encodeURIComponent(scriptName)}/secrets`,
        token,
        {
            method: 'PUT',
            body: { name, text, type: 'secret_text' },
        }
    );
    if (!data.success) {
        throw new Error(`Failed to inject secret [${name}]: ${data.errors?.[0]?.message || 'API rejected'}`);
    }
}

export async function enableWorkerSubdomain(
    accountId: string,
    token: string,
    scriptName: string
): Promise<void> {
    const { res, data } = await cfFetch(
        `accounts/${encodeURIComponent(accountId)}/workers/scripts/${encodeURIComponent(scriptName)}/subdomain`,
        token,
        {
            method: 'POST',
            body: { enabled: true },
        }
    );

    if (!res.ok) {
        const message = data?.errors?.[0]?.message || res.statusText;
        throw new Error(`Failed to enable workers.dev route (${res.status}): ${message}`);
    }
}

export async function queryWorkersSubdomain(
    accountId: string,
    token: string
): Promise<string> {
    try {
        const { data } = await cfFetch<{ subdomain: string }>(
            `accounts/${encodeURIComponent(accountId)}/workers/subdomain`,
            token
        );
        if (data.success && data.result?.subdomain) {
            return data.result.subdomain;
        }
    } catch (e) {
        console.warn('Failed to query subdomain:', e);
    }

    throw new Error('Failed to retrieve Cloudflare workers.dev subdomain. Please check Cloudflare Dashboard -> Workers & Pages to confirm subdomain is active.');
}

export interface CFZone {
    id: string;
    name: string;
    status: string;
    paused?: boolean;
    type?: string;
}

/**
 * Validate and clean user input custom domain (FQDN)
 */
export function cleanHostname(raw: string): string {
    let hostname = (raw || '').trim().toLowerCase();
    // Strip potential protocol headers and query/hash/path fragments
    hostname = hostname.replace(/^(https?:\/\/)+/i, '');
    hostname = hostname.replace(/[/?#].*$/, '');
    hostname = hostname.replace(/:\d+$/, ''); // Remove port number
    return hostname;
}

/**
 * Validate whether domain is a valid FQDN (not workers.dev, at least one sub-level domain)
 */
export function isValidCustomHostname(hostname: string): boolean {
    const cleaned = cleanHostname(hostname);
    if (!cleaned || cleaned.length > 253) return false;
    if (cleaned.endsWith('.workers.dev')) return false;

    // Standard domain segment validation (each segment 1-63 chars, alphanumeric and hyphens, no leading/trailing hyphens)
    const fqdnRegex = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/;
    return fqdnRegex.test(cleaned);
}

/**
 * Longest Suffix Match algorithm
 * Finds the exact matching Zone for the specified hostname from the given Zone list
 * e.g., auth.sub.example.com matches sub.example.com first, then example.com
 */
export function matchZoneForHostname(hostname: string, zones: CFZone[]): CFZone | null {
    const cleaned = cleanHostname(hostname);
    if (!cleaned || !zones || zones.length === 0) return null;

    let bestMatch: CFZone | null = null;
    let longestLength = -1;

    for (const zone of zones) {
        const zoneName = zone.name.toLowerCase().trim();
        // Match exact root domain or subdomain suffix (.zoneName)
        if (cleaned === zoneName || cleaned.endsWith(`.${zoneName}`)) {
            if (zoneName.length > longestLength) {
                longestLength = zoneName.length;
                bestMatch = zone;
            }
        }
    }

    return bestMatch;
}

/**
 * Query all active zones under the current Cloudflare account (requires Zone: Read permission)
 */
export async function getAccountZones(
    token: string,
    accountId?: string
): Promise<CFZone[]> {
    let path = 'zones?per_page=50';
    if (accountId) {
        path += `&account.id=${encodeURIComponent(accountId)}`;
    }

    const { res, data } = await cfFetch<CFZone[]>(path, token);

    if (!res.ok || !data.success) {
        const errMessage = data.errors?.[0]?.message || res.statusText;
        if (res.status === 403 || errMessage.toLowerCase().includes('permission')) {
            throw new Error(`Cloudflare API Token lacks Zone: Read permissions. Please add Zone: Read to the API Token.`);
        }
        throw new Error(`Failed to retrieve managed zones: ${errMessage}`);
    }

    return data.result || [];
}

export interface AttachCustomDomainParams {
    zoneId: string;
    hostname: string;
    service: string;
    environment?: string;
}

/**
 * Attach custom domain to specified Worker
 * API: PUT /accounts/{account_id}/workers/domains
 */
export async function attachWorkerCustomDomain(
    accountId: string,
    token: string,
    params: AttachCustomDomainParams
): Promise<{ id: string; hostname: string; status?: string }> {
    const cleaned = cleanHostname(params.hostname);
    const { res, data } = await cfFetch<{ id: string; hostname: string; status?: string }>(
        `accounts/${encodeURIComponent(accountId)}/workers/domains`,
        token,
        {
            method: 'PUT',
            body: {
                zone_id: params.zoneId,
                hostname: cleaned,
                service: params.service,
                environment: params.environment || 'production',
            },
        }
    );

    if (!res.ok || !data.success || !data.result) {
        const errMessage = data.errors?.[0]?.message || res.statusText;
        if (res.status === 409 || errMessage.toLowerCase().includes('already exists')) {
            throw new Error(`Domain [${cleaned}] binding conflict: DNS record already exists or is assigned to another Worker`);
        }
        throw new Error(`Failed to bind custom domain [${cleaned}]: ${errMessage}`);
    }

    return data.result;
}
