# Kubo Archive — Discord OAuth2

Replace the project files in the connected repository and deploy. Production variables: DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET, DISCORD_REDIRECT_URI (https://kubo-archive.vercel.app/api/auth/callback). Register the exact redirect in Discord Developer Portal. Disable Public Client. Rotate previously exposed credentials. Optional SESSION_SECRET: 64 hex characters; otherwise a domain-separated HMAC of the client secret is used for session signing.

Login uses identify, state, PKCE and signed HttpOnly cookies. Bot token and guild IDs are not used: server joining is not implemented. Chat and comments remain local. No secrets are embedded in the archive.
