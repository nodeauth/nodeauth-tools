import type { DeployState } from '@/shared/types';
import { loadStoredDeployCredentials } from '@/client/core/storage';
import { generateRandomHex256 } from '@/client/core/crypto';

export const DEPLOY_STATE: DeployState = {
    ghToken: '',
    ghUser: '',
    ghEmail: '',
    ghAvatar: '',
    ghRepoSynced: '',
    ghRepoUrl: '',
    cfToken: '',
    cfAccountId: '',
    cfAccountName: '',
    cfGitDeployed: false,
    allowedUsers: '',
    encryptionKey: '',
    jwtSecret: '',
    workerName: 'nodeauth-byos',
    d1DatabaseId: '',
    customDomainEnabled: true,
    customDomain: '',
    customDomainZoneId: '',
    domainConfirmed: false,
    liveUrl: '',
    oauthClientId: '',
    oauthClientSecret: '',
};

export function initDeployState(): void {
    const saved = loadStoredDeployCredentials();
    Object.assign(DEPLOY_STATE, saved);

    // Sensitive credentials strictly isolated in memory; generate 256-bit keys if not initialized on startup
    if (!DEPLOY_STATE.encryptionKey || !DEPLOY_STATE.jwtSecret) {
        regenerateDeployKeys();
    }

    if (DEPLOY_STATE.allowedUsers) {
        const emailInput = document.getElementById('deploy-allowed-users') as HTMLInputElement | null;
        if (emailInput && !emailInput.value) {
            emailInput.value = DEPLOY_STATE.allowedUsers;
        }
    }
}

export function regenerateDeployKeys(): void {
    DEPLOY_STATE.encryptionKey = generateRandomHex256();
    DEPLOY_STATE.jwtSecret = generateRandomHex256();

    const encEl = document.getElementById('deploy-enc-key');
    const jwtEl = document.getElementById('deploy-jwt-secret');
    if (encEl) encEl.textContent = DEPLOY_STATE.encryptionKey;
    if (jwtEl) jwtEl.textContent = DEPLOY_STATE.jwtSecret;
}
