# NodeAuth BYOS Deploy Helper

A client-side utility for generating secrets and encrypting environment variables when self-hosting [NodeAuth](https://nodeauth.io/) (BYOS) on Cloudflare Workers or Docker.

- **Official Website**: https://nodeauth.io/
- **Live Tool**: https://tools.nodeauth.io/
- **Deployment Docs (NodeAuth Wiki)**: https://wiki.nodeauth.io/deploy/

## Features

- **Random Secret Generator**: Generates cryptographically strong random strings (e.g. 64-character / 512-bit keys) for `JWT_SECRET` and `ENCRYPTION_KEY`.
- **Base64 & Hex Encoders**: Formats values with the `base64:` and `hex:` prefixes expected by NodeAuth BYOS.
- **AES-256-GCM Batch Encryptor**:
  - Parses multi-line `KEY=VALUE` blocks in one pass.
  - Derives keys locally with PBKDF2 (100,000 iterations) and encrypts entries via AES-256-GCM.
  - Supports optional license-bound encryption with `NODEAUTH_LICENSE`.
- **UI**: Built-in English/Chinese switcher and light/dark themes.

## Security

- **100% Client-Side**: All key generation, encoding, and encryption run locally in your browser using the Web Crypto API. Nothing is transmitted to any server.
- **Offline Ready**: Works completely offline once loaded.

## Usage

1. Open [tools.nodeauth.io](https://tools.nodeauth.io/).
2. Generate your `JWT_SECRET` (or `ENCRYPTION_KEY`).
3. Paste the `KEY=VALUE` environment variables you want to encrypt (for example, `OAUTH_GOOGLE_CLIENT_ID=...`).
4. Run batch encryption and copy the output into `wrangler.toml`, `.env`, or your Cloudflare Workers dashboard.

## Local Development

```bash
npm install
npm run dev
```

## License

MIT
