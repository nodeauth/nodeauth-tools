import type { DeployState } from '@/shared/types';

const THEME_KEY = 'nodeauth-theme';
const LICENSE_KEY = 'nodeauth-license';

// Sensitive credentials (ghToken, cfToken, oauthClientId, oauthClientSecret, encryptionKey, jwtSecret)
// are kept STRICTLY in memory (DEPLOY_STATE) to eliminate credential exfiltration via XSS.
const SS_GH_USER = 'na_deploy_gh_user';
const SS_GH_EMAIL = 'na_deploy_gh_email';
const SS_GH_AVATAR = 'na_deploy_gh_avatar';
const SS_CF_ACC_ID = 'na_deploy_cf_account_id';
const SS_CF_ACC_NAME = 'na_deploy_cf_account_name';
const SS_CF_GIT_DEPLOYED = 'na_deploy_cf_git_deployed';
const SS_DEPLOY_LIVE_URL = 'na_deploy_live_url';
const SS_DEPLOY_WORKER_NAME = 'na_deploy_worker_name';
const SS_DEPLOY_D1_ID = 'na_deploy_d1_id';
const SS_DEPLOY_ALLOWED_USERS = 'na_deploy_allowed_users';

const LEGACY_SENSITIVE_SESSION_KEYS = [
    'na_deploy_gh_token',
    'na_deploy_cf_token',
    'na_deploy_oauth_client_id',
    'na_deploy_oauth_client_secret',
    'na_deploy_enc_key',
    'na_deploy_jwt_secret',
];

export function getSavedTheme(): string | null {
    return localStorage.getItem(THEME_KEY);
}

export function saveTheme(theme: string): void {
    localStorage.setItem(THEME_KEY, theme);
}

export function getSavedLicense(): string | null {
    // Proactively migrate/purge legacy persistent localStorage license entry
    try {
        const legacy = localStorage.getItem(LICENSE_KEY);
        if (legacy) {
            sessionStorage.setItem(LICENSE_KEY, legacy);
            localStorage.removeItem(LICENSE_KEY);
        }
    } catch {}
    return sessionStorage.getItem(LICENSE_KEY);
}

export function saveLicense(license: string): void {
    try {
        localStorage.removeItem(LICENSE_KEY);
    } catch {}
    if (license) {
        sessionStorage.setItem(LICENSE_KEY, license);
    } else {
        sessionStorage.removeItem(LICENSE_KEY);
    }
}

export function loadStoredDeployCredentials(): Partial<DeployState> {
    // Proactively purge any sensitive tokens that might have been stored by legacy code
    try {
        for (const key of LEGACY_SENSITIVE_SESSION_KEYS) {
            sessionStorage.removeItem(key);
        }
    } catch {}

    return {
        ghToken: '', // In-memory only
        ghUser: sessionStorage.getItem(SS_GH_USER) || '',
        ghEmail: sessionStorage.getItem(SS_GH_EMAIL) || '',
        ghAvatar: sessionStorage.getItem(SS_GH_AVATAR) || '',
        cfToken: '', // In-memory only
        cfAccountId: sessionStorage.getItem(SS_CF_ACC_ID) || '',
        cfAccountName: sessionStorage.getItem(SS_CF_ACC_NAME) || '',
        cfGitDeployed: sessionStorage.getItem(SS_CF_GIT_DEPLOYED) === 'true',
        liveUrl: sessionStorage.getItem(SS_DEPLOY_LIVE_URL) || '',
        workerName: sessionStorage.getItem(SS_DEPLOY_WORKER_NAME) || 'nodeauth-byos',
        d1DatabaseId: sessionStorage.getItem(SS_DEPLOY_D1_ID) || '',
        allowedUsers: sessionStorage.getItem(SS_DEPLOY_ALLOWED_USERS) || '',
        encryptionKey: '',
        jwtSecret: '',
        oauthClientId: '', // In-memory only
        oauthClientSecret: '', // In-memory only
    };
}

export function saveStoredGitDeployed(deployed: boolean): void {
    if (deployed) {
        sessionStorage.setItem(SS_CF_GIT_DEPLOYED, 'true');
    } else {
        sessionStorage.removeItem(SS_CF_GIT_DEPLOYED);
    }
}

export function saveStoredGitHubCredentials(user: string, avatar: string, email?: string): void {
    sessionStorage.setItem(SS_GH_USER, user);
    sessionStorage.setItem(SS_GH_AVATAR, avatar);
    if (email) {
        sessionStorage.setItem(SS_GH_EMAIL, email);
    } else {
        sessionStorage.removeItem(SS_GH_EMAIL);
    }
}

export function clearStoredGitHubCredentials(): void {
    sessionStorage.removeItem(SS_GH_USER);
    sessionStorage.removeItem(SS_GH_AVATAR);
    sessionStorage.removeItem(SS_GH_EMAIL);
}

export function saveStoredCloudflareCredentials(accountId: string, accountName: string): void {
    sessionStorage.setItem(SS_CF_ACC_ID, accountId);
    sessionStorage.setItem(SS_CF_ACC_NAME, accountName);
}

export function clearStoredCloudflareCredentials(): void {
    sessionStorage.removeItem(SS_CF_ACC_ID);
    sessionStorage.removeItem(SS_CF_ACC_NAME);
}

export function saveStoredDeploymentResult(params: {
    liveUrl: string;
    workerName?: string;
    d1DatabaseId?: string;
    allowedUsers?: string;
}): void {
    if (params.liveUrl) sessionStorage.setItem(SS_DEPLOY_LIVE_URL, params.liveUrl);
    if (params.workerName) sessionStorage.setItem(SS_DEPLOY_WORKER_NAME, params.workerName);
    if (params.d1DatabaseId) sessionStorage.setItem(SS_DEPLOY_D1_ID, params.d1DatabaseId);
    if (params.allowedUsers) sessionStorage.setItem(SS_DEPLOY_ALLOWED_USERS, params.allowedUsers);
}

export function clearStoredDeploymentResult(): void {
    sessionStorage.removeItem(SS_DEPLOY_LIVE_URL);
    sessionStorage.removeItem(SS_DEPLOY_WORKER_NAME);
    sessionStorage.removeItem(SS_DEPLOY_D1_ID);
    sessionStorage.removeItem(SS_DEPLOY_ALLOWED_USERS);
}
