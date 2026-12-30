# Run Boost Social 24/7

1. In Render (render.com), choose **New > Blueprint** and pick this GitHub repository.
   It reads `render.yaml`. The plan and disk are paid.
2. Type the values it asks for:
   - `APP_PASSWORD`: your sign-in password, at least 12 characters (any user name works).
   - `ANTHROPIC_API_KEY`: from the Claude Console. Usage is billed.
   - `PUBLISH_WEBHOOK_URL`: leave empty for test mode. Posts and replies wait for your approval unless you change it in Settings.
   - `TZ`: your time zone, for example `America/New_York`.
3. Open the address Render gives you and sign in.

## Sign in with Microsoft
In the Entra admin center, open the company app registration (the CRM's can be reused), add the redirect
address `https://YOUR-APP/api/auth/microsoft/callback` (type Web), and create a client secret. Set
`MS_CLIENT_ID`, `MS_CLIENT_SECRET`, `MS_TENANT` (the directory ID, not `common`) and `SESSION_SECRET`
(any long random text), then redeploy. Only boostoxygen.com accounts get in (`ALLOWED_DOMAIN` changes it).

## Zapier or Make
**Publishing:** a "catch webhook" trigger. It receives `type`, `platform`, `text`, `mediaUrl`, `commentId`.
Route `type = post` to the platform's publish action and `type = reply` to its reply action.

**Comments in:** on a new comment, POST JSON to `https://YOUR-APP/api/inbound` with Basic auth
(your app password): `{"text": "...", "platform": "instagram", "commentId": "..."}`.
Which platforms offer comment triggers and reply actions depends on the tool.
