import { vi } from 'vitest';
import { webcrypto } from 'node:crypto';

// 🛡️ Web Crypto alignment: ensure SubtleCrypto algorithms (AES-GCM, PBKDF2, HMAC) match browser behavior
if (!globalThis.crypto || !globalThis.crypto.subtle) {
    vi.stubGlobal('crypto', webcrypto);
}
if (typeof window !== 'undefined' && (!window.crypto || !window.crypto.subtle)) {
    (window as any).crypto = webcrypto;
}
