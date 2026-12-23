export interface DeployState {
    ghToken: string;
    ghUser: string;
    ghAvatar: string;
    ghEmail: string;
    ghRepoSynced?: 'existing' | 'forked' | 'pending' | 'failed' | '';
    ghRepoUrl?: string;
    cfAccountId: string;
    cfToken: string;
    cfAccountName: string;
    cfGitDeployed?: boolean;
    allowedUsers: string;
    encryptionKey: string;
    jwtSecret: string;
    workerName: string;
    d1DatabaseId: string;
    customDomainEnabled?: boolean;
    customDomain?: string;
    customDomainZoneId?: string;
    domainConfirmed?: boolean;
    liveUrl: string;
    oauthClientId: string;
    oauthClientSecret: string;
}

export interface CloudflareProxyResponse<T = any> {
    success: boolean;
    errors?: Array<{ code?: number; message: string }>;
    messages?: string[];
    result?: T;
}

export interface GitHubUser {
    login: string;
    id: number;
    avatar_url: string;
    email: string | null;
}

export interface GitHubEmail {
    email: string;
    primary: boolean;
    verified: boolean;
    visibility: string | null;
}
