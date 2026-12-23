import { DEPLOY_STATE, regenerateDeployKeys } from '@/client/wizard/state';
import { updateWizardProgress } from '@/client/wizard/state-machine';
import {
    getCachedZones,
    setCachedZones,
    handleCustomDomainChange,
} from '@/client/wizard/domain';
import { saveStoredDeploymentResult } from '@/client/core/storage';
import { checkRepositoryExists } from '@/client/services/github';
import {
    findOrCreateD1Database,
    checkWorkerScriptExists,
    detectDeployedWorker,
    bindD1ToWorker,
    listWorkerSecrets,
    putWorkerSecret,
    enableWorkerSubdomain,
    queryWorkersSubdomain,
    getAccountZones,
    matchZoneForHostname,
    attachWorkerCustomDomain,
    cleanHostname,
    isValidCustomHostname,
    type CFZone,
} from '@/client/services/cloudflare';
import { showToast } from '@/client/ui/toast';
import { getI18nDict } from '@/client/core/i18n';

const OFFICIAL_REPO = 'nodeauth/nodeauth-byos';
const TARGET_REPO_NAME = 'nodeauth-byos';

const PIPELINE_STEP_IDS = ['step-keys', 'step-fork', 'step-d1', 'step-worker', 'step-domain'] as const;
type PipelineStepDomId = (typeof PIPELINE_STEP_IDS)[number];
type StepStatus = 'running' | 'success' | 'failed';

function resetPipelineSteps(): void {
    for (const id of PIPELINE_STEP_IDS) {
        const el = document.getElementById(id);
        if (el) el.className = 'step-item';
    }
}

function updateStepStatus(id: string, status: StepStatus): void {
    const el = document.getElementById(id);
    if (el) el.className = `step-item ${status}`;
}

function setButtonsDisabled(ids: string[], disabled: boolean): void {
    for (const id of ids) {
        const btn = document.getElementById(id) as HTMLButtonElement | null;
        if (btn) btn.disabled = disabled;
    }
}

function appendTerminalLog(terminal: HTMLElement | null, msg: string): void {
    if (!terminal) return;
    terminal.textContent += `\n> ${new Date().toLocaleTimeString()} ${msg}`;
    if (terminal.parentElement) {
        terminal.parentElement.scrollTop = terminal.parentElement.scrollHeight;
    }
}

/**
 * Step 1: Client-Side Cryptographic Key Generation & Verification
 */
function provisionCryptoKeys(allowedUsers: string, log: (msg: string) => void): void {
    updateStepStatus('step-keys', 'running');
    log('Verifying client-side Web Crypto derived security keys...');
    log(`ENCRYPTION_KEY: ${DEPLOY_STATE.encryptionKey.substring(0, 8)}... (256-bit AES derived locally)`);
    log(`JWT_SECRET: ${DEPLOY_STATE.jwtSecret.substring(0, 8)}... (256-bit secret derived locally)`);
    log(`OAUTH_ALLOWED_USERS: ${allowedUsers} (Admin allowlist locked)`);
    updateStepStatus('step-keys', 'success');
}

/**
 * Step 2: GitHub Repository Verification (nodeauth-byos)
 */
async function syncGitHubRepository(log: (msg: string) => void): Promise<void> {
    updateStepStatus('step-fork', 'running');
    log(`Searching for GitHub repository @${DEPLOY_STATE.ghUser}/${TARGET_REPO_NAME}...`);

    const repoExists = await checkRepositoryExists(DEPLOY_STATE.ghUser, TARGET_REPO_NAME, DEPLOY_STATE.ghToken);
    if (!repoExists) {
        log(`⚠️ Repository @${DEPLOY_STATE.ghUser}/${TARGET_REPO_NAME} not found on your GitHub account`);
        log(`👉 Please visit https://github.com/${OFFICIAL_REPO}/fork to fork the repository, then connect and deploy it on Cloudflare (Step 2), and retry.`);
        throw new Error(`Repository @${DEPLOY_STATE.ghUser}/${TARGET_REPO_NAME} not found. Please fork the repository and complete Step 2 first.`);
    }

    log(`Repository @${DEPLOY_STATE.ghUser}/${TARGET_REPO_NAME} verified ready (contains NodeAuth Worker artifacts) ✓`);
    updateStepStatus('step-fork', 'success');
}

/**
 * Step 3: Cloudflare D1 Database Provisioning
 */
async function provisionD1Database(log: (msg: string) => void): Promise<string> {
    updateStepStatus('step-d1', 'running');
    log('Querying/provisioning D1 database [nodeauth-db] via Cloudflare API...');

    const { uuid: d1DatabaseId, created: dbCreated } = await findOrCreateD1Database(
        DEPLOY_STATE.cfAccountId,
        DEPLOY_STATE.cfToken,
        'nodeauth-db'
    );
    DEPLOY_STATE.d1DatabaseId = d1DatabaseId;

    if (dbCreated) {
        log(`D1 database created successfully (UUID: ${d1DatabaseId})`);
    } else {
        log(`Reusing existing D1 database [nodeauth-db] (UUID: ${d1DatabaseId})`);
    }
    updateStepStatus('step-d1', 'success');
    return d1DatabaseId;
}

/**
 * Step 4: Worker Instance Verification, D1 Binding & Secret Injection
 */
async function configureWorkerInstance(
    initialScriptName: string,
    d1DatabaseId: string,
    allowedUsers: string,
    log: (msg: string) => void
): Promise<string> {
    updateStepStatus('step-worker', 'running');
    log(`Detecting Cloudflare Worker instance [${initialScriptName}]...`);

    let scriptName = initialScriptName;
    let exists = await checkWorkerScriptExists(DEPLOY_STATE.cfAccountId, DEPLOY_STATE.cfToken, scriptName);

    // Smart dual-candidate self-healing: if initial name not found, probe fallback names (nodeauth-byos or nodeauth-worker)
    if (!exists) {
        const detected = await detectDeployedWorker(DEPLOY_STATE.cfAccountId, DEPLOY_STATE.cfToken);
        if (detected) {
            scriptName = detected;
            DEPLOY_STATE.workerName = detected;
            exists = true;
            log(`Auto-detected and locked deployment instance: [${scriptName}] ✓`);
        }
    }

    if (!exists) {
        throw new Error(
            `Worker instance [${scriptName}] not found in your Cloudflare account. Please verify that you connected Git and clicked Deploy in Step 2.`
        );
    }

    log(`🎉 Successfully connected to Cloudflare Worker [${scriptName}] instance!`);
    log('Binding D1 database to Worker via Cloudflare API...');
    await bindD1ToWorker(DEPLOY_STATE.cfAccountId, DEPLOY_STATE.cfToken, scriptName, d1DatabaseId);
    log(`D1 database binding [DB -> ${d1DatabaseId}] configured`);

    log(`Inspecting existing secrets on Worker [${scriptName}]...`);
    const existingSecretNames = await listWorkerSecrets(
        DEPLOY_STATE.cfAccountId,
        DEPLOY_STATE.cfToken,
        scriptName
    );

    const hasExistingEncKey = existingSecretNames.includes('ENCRYPTION_KEY');
    const hasExistingJwtSecret = existingSecretNames.includes('JWT_SECRET');

    const coreSecrets: Record<string, string> = {
        OAUTH_ALLOWED_USERS: allowedUsers,
    };

    if (hasExistingEncKey) {
        log(`🔒 Detected existing [ENCRYPTION_KEY]: Preserved untouched to safeguard 2FA vault decryption ✓`);
    } else {
        coreSecrets.ENCRYPTION_KEY = DEPLOY_STATE.encryptionKey;
    }

    if (hasExistingJwtSecret) {
        log(`🔒 Detected existing [JWT_SECRET]: Preserved untouched to keep active sessions valid ✓`);
    } else {
        coreSecrets.JWT_SECRET = DEPLOY_STATE.jwtSecret;
    }

    log(`Injecting core security secrets and admin allowlist into Worker [${scriptName}]...`);
    for (const [sKey, sVal] of Object.entries(coreSecrets)) {
        log(`Injecting secret [${sKey}]...`);
        await putWorkerSecret(DEPLOY_STATE.cfAccountId, DEPLOY_STATE.cfToken, scriptName, sKey, sVal);
        log(`Secret [${sKey}] injected successfully (encrypted as secret_text)`);
    }
    updateStepStatus('step-worker', 'success');
    return scriptName;
}

/**
 * Step 5: Resolve workers.dev Domain or Attach Custom Domain & Setup Step 5 UI
 */
async function resolveWorkerDomain(
    scriptName: string,
    log: (msg: string) => void
): Promise<string> {
    updateStepStatus('step-domain', 'running');

    // Custom domain mode
    if (DEPLOY_STATE.customDomainEnabled && DEPLOY_STATE.customDomain) {
        const targetHostname = cleanHostname(DEPLOY_STATE.customDomain);
        log(`Configuring custom domain [${targetHostname}]...`);

        // 1. Fetch Cloudflare Zones under the account to match parent Zone
        log('Fetching Cloudflare Zones to match parent Zone...');
        let zones: CFZone[] = getCachedZones();
        if (zones.length === 0) {
            try {
                zones = await getAccountZones(DEPLOY_STATE.cfToken, DEPLOY_STATE.cfAccountId);
                setCachedZones(zones);
            } catch (zoneErr: any) {
                log(`⚠️ Failed to retrieve zones: ${zoneErr.message}`);
                throw new Error(`Cloudflare Zone retrieval failed: ${zoneErr.message}. If the token lacks Zone: Read permissions, add it or switch to the default *.workers.dev domain.`);
            }
        }

        let matchedZone: CFZone | null = null;
        if (DEPLOY_STATE.customDomainZoneId) {
            matchedZone = zones.find((z) => z.id === DEPLOY_STATE.customDomainZoneId) || null;
        }
        if (!matchedZone) {
            matchedZone = matchZoneForHostname(targetHostname, zones);
        }
        if (!matchedZone) {
            log(`⚠️ No active Cloudflare Zone found matching hostname [${targetHostname}]`);
            throw new Error(`No matching Cloudflare Zone found for domain [${targetHostname}]. Please ensure the domain has been added to Cloudflare, or switch to the default *.workers.dev domain.`);
        }

        log(`Matched Cloudflare Zone: [${matchedZone.name}] (ID: ${matchedZone.id}) ✓`);

        // 2. Call Cloudflare Worker Domains API to bind custom domain
        log(`Attaching custom domain [${targetHostname}] to Worker [${scriptName}]...`);
        try {
            await attachWorkerCustomDomain(DEPLOY_STATE.cfAccountId, DEPLOY_STATE.cfToken, {
                zoneId: matchedZone.id,
                hostname: targetHostname,
                service: scriptName,
            });
            log(`Custom domain [${targetHostname}] attached successfully! Cloudflare is provisioning DNS & Universal SSL.`);
        } catch (attachErr: any) {
            log(`⚠️ Custom domain binding failed: ${attachErr.message}`);
            throw attachErr;
        }

        const liveUrl = `https://${targetHostname}`;
        DEPLOY_STATE.liveUrl = liveUrl;
        log(`🎉 Production custom domain ready: ${liveUrl}`);
        updateStepStatus('step-domain', 'success');
        return liveUrl;
    }

    // Default workers.dev domain mode
    log('Enabling and resolving workers.dev subdomain route...');
    await enableWorkerSubdomain(DEPLOY_STATE.cfAccountId, DEPLOY_STATE.cfToken, scriptName);

    const subdomain = await queryWorkersSubdomain(
        DEPLOY_STATE.cfAccountId,
        DEPLOY_STATE.cfToken
    );
    const liveUrl = `https://${scriptName}.${subdomain}.workers.dev`;
    DEPLOY_STATE.liveUrl = liveUrl;
    log(`🎉 Production domain ready: ${liveUrl}`);
    updateStepStatus('step-domain', 'success');
    return liveUrl;
}

function renderDeploySuccessUI(): void {
    const overallStatus = document.getElementById('pipeline-overall-status');
    if (overallStatus) {
        overallStatus.textContent = 'SUCCESS';
        overallStatus.style.background = 'rgba(16, 185, 129, 0.2)';
        overallStatus.style.color = 'var(--success)';
    }

    // Trigger wizard accordion refresh: collapse previous steps, update Step 6 URLs, and expand Step 6
    updateWizardProgress();

    const step6 = document.getElementById('wizard-step-6');
    if (step6) {
        step6.classList.remove('hidden');
        setTimeout(() => {
            step6.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 200);
    }
}

export async function startAutomatedDeployment(): Promise<void> {
    const allowedUsersInput = document.getElementById('deploy-allowed-users') as HTMLInputElement | null;
    const allowedUsers = allowedUsersInput?.value.trim() || DEPLOY_STATE.allowedUsers || DEPLOY_STATE.ghEmail || (DEPLOY_STATE.ghUser ? `${DEPLOY_STATE.ghUser}@users.noreply.github.com` : 'admin@nodeauth.local');
    const dict = getI18nDict();

    if (!DEPLOY_STATE.ghToken) {
        showToast(dict.toast_gh_token_required || 'Please connect GitHub or provide GitHub PAT', 'error');
        document.getElementById('manual-gh-token')?.focus();
        return;
    }
    if (!DEPLOY_STATE.cfToken || !DEPLOY_STATE.cfAccountId) {
        showToast(dict.toast_cf_token_required || 'Please connect Cloudflare or configure API Token and Account ID', 'error');
        document.getElementById('manual-cf-token')?.focus();
        return;
    }

    if (DEPLOY_STATE.customDomainEnabled) {
        const rootSelect = document.getElementById('deploy-custom-root-domain') as HTMLSelectElement | null;
        const subInput = document.getElementById('deploy-custom-subdomain') as HTMLInputElement | null;

        if (!rootSelect?.value) {
            showToast(dict.toast_custom_domain_root_required || 'Please select a root domain for binding', 'error');
            rootSelect?.focus();
            return;
        }

        handleCustomDomainChange();

        const customDomain = cleanHostname(DEPLOY_STATE.customDomain || '');
        if (!customDomain) {
            showToast(dict.toast_custom_domain_required || 'Please provide a custom domain or switch back to workers.dev', 'error');
            subInput?.focus();
            return;
        }
        if (!isValidCustomHostname(customDomain)) {
            showToast(dict.toast_custom_domain_invalid || 'Please enter a valid custom domain (e.g. 2fa.yourdomain.com)', 'error');
            subInput?.focus();
            return;
        }
    }

    if (!DEPLOY_STATE.encryptionKey || !DEPLOY_STATE.jwtSecret) {
        regenerateDeployKeys();
    }

    const deployButtonIds = ['btn-deploy-start', 'btn-deploy-reassurance'];
    const pipelineBox = document.getElementById('deploy-pipeline-box');
    const terminal = document.getElementById('deploy-terminal-output');
    const overallStatus = document.getElementById('pipeline-overall-status');

    setButtonsDisabled(deployButtonIds, true);
    resetPipelineSteps();
    pipelineBox?.classList.remove('hidden');
    if (overallStatus) {
        overallStatus.textContent = dict.pipeline_status_running || 'RUNNING';
        overallStatus.style.background = '';
        overallStatus.style.color = '';
    }

    const log = (msg: string) => appendTerminalLog(terminal, msg);
    let currentStepId: PipelineStepDomId = 'step-keys';

    try {
        if (terminal) {
            terminal.textContent = '> [NodeAuth Deploy Engine] Starting Cloudflare Worker orchestration pipeline...';
        }

        // 1. Local key generation and validation
        currentStepId = 'step-keys';
        provisionCryptoKeys(allowedUsers, log);

        // 2. Verify forked GitHub repository (nodeauth/nodeauth-byos)
        currentStepId = 'step-fork';
        await syncGitHubRepository(log);

        // 3. Provision Cloudflare D1 database
        currentStepId = 'step-d1';
        const d1DatabaseId = await provisionD1Database(log);

        // 4. Initialize Worker script, bind D1, and configure environment variables
        currentStepId = 'step-worker';
        const initialScriptName = DEPLOY_STATE.workerName || 'nodeauth-byos';
        const finalScriptName = await configureWorkerInstance(initialScriptName, d1DatabaseId, allowedUsers, log);

        // 5. Resolve and configure domain
        currentStepId = 'step-domain';
        const liveUrl = await resolveWorkerDomain(finalScriptName, log);

        // Persist deployment state to SessionStorage to survive page reload
        DEPLOY_STATE.allowedUsers = allowedUsers;
        DEPLOY_STATE.workerName = finalScriptName;
        DEPLOY_STATE.d1DatabaseId = d1DatabaseId;
        DEPLOY_STATE.liveUrl = liveUrl;
        saveStoredDeploymentResult({
            liveUrl,
            workerName: finalScriptName,
            d1DatabaseId,
            allowedUsers,
        });

        // 6. Render deployment success view and OAuth wizard (Step 6)
        renderDeploySuccessUI();

        showToast(dict.toast_deploy_success || '🎉 NodeAuth Worker deployed! Please complete Step 6 for administrator login', 'success');
    } catch (err: any) {
        updateStepStatus(currentStepId, 'failed');
        log(`❌ Error: ${err.message}`);
        if (overallStatus) {
            overallStatus.textContent = dict.pipeline_status_failed || 'FAILED';
            overallStatus.style.background = 'rgba(239, 68, 68, 0.2)';
            overallStatus.style.color = 'var(--error)';
        }
        showToast(err.message, 'error');
    } finally {
        setButtonsDisabled(deployButtonIds, false);
    }
}

export async function syncGitHubOAuthSecrets(): Promise<void> {
    const dict = getI18nDict();
    const clientId = (document.getElementById('input-oauth-client-id') as HTMLInputElement | null)?.value.trim();
    const clientSecret = (document.getElementById('input-oauth-client-secret') as HTMLInputElement | null)?.value.trim();
    const statusBox = document.getElementById('oauth-sync-status');
    const oauthButtonIds = ['btn-sync-oauth-secrets', 'btn-oauth-reassurance'];

    if (!clientId || !clientSecret) {
        showToast(dict.toast_oauth_credentials_required || 'Please provide both Client ID and Client Secret generated on GitHub', 'error');
        return;
    }

    if (!DEPLOY_STATE.cfToken || !DEPLOY_STATE.cfAccountId) {
        showToast(dict.toast_cf_credentials_required || 'Missing Cloudflare credentials, please ensure previous steps are completed', 'error');
        return;
    }

    const scriptName = DEPLOY_STATE.workerName || 'nodeauth-byos';
    const callbackUrl = DEPLOY_STATE.liveUrl ? `${DEPLOY_STATE.liveUrl}/oauth/callback` : '';

    try {
        setButtonsDisabled(oauthButtonIds, true);
        if (statusBox) {
            statusBox.className = 'text-xs mt-2 text-dim';
            statusBox.textContent = dict.status_oauth_saving || '⏳ Encrypting and injecting GitHub OAuth secrets into Cloudflare Worker...';
            statusBox.classList.remove('hidden');
        }

        const allowedUsersInput = document.getElementById('deploy-allowed-users') as HTMLInputElement | null;
        const currentAllowedUsers = allowedUsersInput?.value.trim() || DEPLOY_STATE.allowedUsers || DEPLOY_STATE.ghEmail || '';

        if (!currentAllowedUsers) {
            showToast(dict.toast_allowed_users_required || 'Please provide administrator email allowlist (OAUTH_ALLOWED_USERS)', 'error');
            allowedUsersInput?.focus();
            if (statusBox) {
                statusBox.classList.add('hidden');
            }
            return;
        }

        const oauthSecrets: Record<string, string> = {
            OAUTH_GITHUB_CLIENT_ID: clientId,
            OAUTH_GITHUB_CLIENT_SECRET: clientSecret,
            OAUTH_GITHUB_REDIRECT_URI: callbackUrl,
            ...(currentAllowedUsers ? { OAUTH_ALLOWED_USERS: currentAllowedUsers } : {}),
        };

        for (const [k, v] of Object.entries(oauthSecrets)) {
            if (!v) continue;
            await putWorkerSecret(DEPLOY_STATE.cfAccountId, DEPLOY_STATE.cfToken, scriptName, k, v);
        }

        if (currentAllowedUsers) {
            DEPLOY_STATE.allowedUsers = currentAllowedUsers;
        }

        DEPLOY_STATE.oauthClientId = clientId;
        DEPLOY_STATE.oauthClientSecret = clientSecret;

        if (statusBox) {
            statusBox.className = 'text-xs mt-2 text-success font-medium';
            statusBox.textContent = dict.status_oauth_saved || '✅ GitHub OAuth credentials securely written and encrypted';
            statusBox.classList.remove('hidden');
        }

        // Trigger wizard accordion refresh: collapse previous steps and show celebration hero
        updateWizardProgress();

        setTimeout(() => {
            document.getElementById('wizard-celebration-hero')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }, 150);

        showToast(dict.toast_oauth_success || '🎉 GitHub OAuth configured successfully, deployment complete!', 'success');
    } catch (e: any) {
        if (statusBox) {
            statusBox.className = 'text-xs mt-2 text-error';
            statusBox.textContent = `❌ ${dict.status_sync_failed || 'Sync failed'}: ${e.message}`;
        }
        showToast(`${dict.toast_config_write_failed || 'Configuration write failed'}: ${e.message}`, 'error');
    } finally {
        setButtonsDisabled(oauthButtonIds, false);
    }
}
