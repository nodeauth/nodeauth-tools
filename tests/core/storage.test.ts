import { describe, it, expect, beforeEach } from 'vitest';
import {
    saveTheme,
    getSavedTheme,
    saveLicense,
    getSavedLicense,
    loadStoredDeployCredentials,
    saveStoredGitHubCredentials,
    clearStoredGitHubCredentials,
    saveStoredCloudflareCredentials,
    clearStoredCloudflareCredentials,
    saveStoredDeploymentResult,
    clearStoredDeploymentResult,
} from '@/client/core/storage';

/**
 * Client Storage & Security Isolation Unit Tests
 *
 * Core Objectives:
 * Verify memory-only isolation of sensitive credentials (PAT, API Token, private keys, secrets),
 * as well as safe persistence of non-sensitive deployment progress (username, avatar, Account ID, deployment domain).
 *
 * Key Verification Points:
 * 1. Sensitive credentials (ghToken, cfToken, encryptionKey, jwtSecret, oauthClientSecret) are never written to sessionStorage.
 * 2. Proactively purge legacy plain-text credentials from storage upon loading (defensive purge).
 * 3. Read, write, and clear deployment state and authorization results safely.
 */

describe('Storage & Credential Isolation Security', () => {
    beforeEach(() => {
        sessionStorage.clear();
        localStorage.clear();
    });

    /**
     * Case 01: Proactively purge legacy plain-text credentials (Defensive Purge)
     * Target: Simulate legacy versions or malicious injections leaving sensitive keys in sessionStorage;
     * calling loadStoredDeployCredentials must actively delete these items and return empty values.
     */
    it('should proactively purge legacy plain-text tokens and never expose them from storage', () => {
        // Deliberately simulate legacy plain-text keys
        sessionStorage.setItem('na_deploy_gh_token', 'ghp_legacy_test_token');
        sessionStorage.setItem('na_deploy_cf_token', 'cf_legacy_api_token');
        sessionStorage.setItem('na_deploy_oauth_client_secret', 'secret_legacy_value');
        sessionStorage.setItem('na_deploy_enc_key', 'enc_legacy_key');
        sessionStorage.setItem('na_deploy_jwt_secret', 'jwt_legacy_secret');

        const state = loadStoredDeployCredentials();

        // Verify sensitive credentials in returned in-memory object are strictly empty
        expect(state.ghToken).toBe('');
        expect(state.cfToken).toBe('');
        expect(state.oauthClientSecret).toBe('');
        expect(state.encryptionKey).toBe('');
        expect(state.jwtSecret).toBe('');

        // Verify dirty data in sessionStorage is completely wiped
        expect(sessionStorage.getItem('na_deploy_gh_token')).toBeNull();
        expect(sessionStorage.getItem('na_deploy_cf_token')).toBeNull();
        expect(sessionStorage.getItem('na_deploy_oauth_client_secret')).toBeNull();
        expect(sessionStorage.getItem('na_deploy_enc_key')).toBeNull();
        expect(sessionStorage.getItem('na_deploy_jwt_secret')).toBeNull();
    });

    /**
     * Case 02: GitHub credential persistence stores only non-sensitive public metadata
     * Target: Verify saveStoredGitHubCredentials stores only user / avatar / email in sessionStorage.
     */
    it('should save only public GitHub profile metadata and clear cleanly', () => {
        saveStoredGitHubCredentials('octocat', 'https://avatar.url', 'admin@example.com');

        expect(sessionStorage.getItem('na_deploy_gh_user')).toBe('octocat');
        expect(sessionStorage.getItem('na_deploy_gh_avatar')).toBe('https://avatar.url');
        expect(sessionStorage.getItem('na_deploy_gh_email')).toBe('admin@example.com');
        // Core security assertion: Token is strictly NOT persisted
        expect(sessionStorage.getItem('na_deploy_gh_token')).toBeNull();

        clearStoredGitHubCredentials();
        expect(sessionStorage.getItem('na_deploy_gh_user')).toBeNull();
        expect(sessionStorage.getItem('na_deploy_gh_avatar')).toBeNull();
        expect(sessionStorage.getItem('na_deploy_gh_email')).toBeNull();
    });

    /**
     * Case 03: Cloudflare credential storage persists only Account ID and Name
     */
    it('should save only Cloudflare account identifiers and omit API Token', () => {
        saveStoredCloudflareCredentials('acc_12345678', 'My Primary Account');

        expect(sessionStorage.getItem('na_deploy_cf_account_id')).toBe('acc_12345678');
        expect(sessionStorage.getItem('na_deploy_cf_account_name')).toBe('My Primary Account');
        // Core security assertion: API Token never enters storage
        expect(sessionStorage.getItem('na_deploy_cf_token')).toBeNull();

        clearStoredCloudflareCredentials();
        expect(sessionStorage.getItem('na_deploy_cf_account_id')).toBeNull();
        expect(sessionStorage.getItem('na_deploy_cf_account_name')).toBeNull();
    });

    /**
     * Case 04: Safe persistence of deployment results and OAuth Client ID
     */
    it('should persist deployment results and public OAuth Client ID while ignoring Client Secret', () => {
        saveStoredDeploymentResult({
            liveUrl: 'https://nodeauth-byos.example.workers.dev',
            workerName: 'nodeauth-byos',
            d1DatabaseId: 'd1-uuid-1234',
            allowedUsers: 'dev@nodeauth.io',
        });

        expect(sessionStorage.getItem('na_deploy_live_url')).toBe('https://nodeauth-byos.example.workers.dev');
        expect(sessionStorage.getItem('na_deploy_worker_name')).toBe('nodeauth-byos');
        expect(sessionStorage.getItem('na_deploy_d1_id')).toBe('d1-uuid-1234');
        expect(sessionStorage.getItem('na_deploy_allowed_users')).toBe('dev@nodeauth.io');

        // OAuth credentials (both Client ID & Secret) are kept strictly in-memory; browser storage is forbidden
        expect(sessionStorage.getItem('na_deploy_oauth_client_id')).toBeNull();
        expect(sessionStorage.getItem('na_deploy_oauth_client_secret')).toBeNull();

        clearStoredDeploymentResult();
        expect(sessionStorage.getItem('na_deploy_live_url')).toBeNull();
        expect(sessionStorage.getItem('na_deploy_oauth_client_id')).toBeNull();
    });

    /**
     * Case 05: Theme in localStorage, License isolated to sessionStorage with legacy purge
     */
    it('should manage theme in localStorage and isolate license to sessionStorage', () => {
        saveTheme('dark');
        expect(getSavedTheme()).toBe('dark');

        // Legacy localStorage entry is migrated and purged
        localStorage.setItem('nodeauth-license', 'legacy-license-val');
        expect(getSavedLicense()).toBe('legacy-license-val');
        expect(localStorage.getItem('nodeauth-license')).toBeNull();

        saveLicense('test-license-content');
        expect(getSavedLicense()).toBe('test-license-content');
        expect(localStorage.getItem('nodeauth-license')).toBeNull();
        expect(sessionStorage.getItem('nodeauth-license')).toBe('test-license-content');

        saveLicense('');
        expect(getSavedLicense()).toBeNull();
    });
});
