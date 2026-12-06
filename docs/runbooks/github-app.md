# GitHub sign-in: create the GitHub app

Sign-in uses Keycloak with GitHub as the only identity provider. Keycloak needs a GitHub
app's client ID and secret. Make **one app per address**: one for production
(`https://learn.<DOMAIN>`) and, if you run the stack locally, one for
`http://localhost:8080`. GitHub allows a single callback URL per OAuth app.

Either kind of app works: a classic **OAuth App** (simplest) or a **GitHub App**.

## OAuth App (recommended)

1. GitHub → your avatar → **Settings → Developer settings → OAuth Apps → New OAuth App**.
2. Fill in:

   | Field | Production | Local stack |
   |---|---|---|
   | Application name | `Pepper Learn` | `Pepper Learn (dev)` |
   | Homepage URL | `https://learn.<DOMAIN>` | `http://localhost:8080` |
   | Authorization callback URL | `https://learn.<DOMAIN>/auth/realms/learn/broker/github/endpoint` | `http://localhost:8080/auth/realms/learn/broker/github/endpoint` |

3. **Register application**. Copy the **Client ID**. Click **Generate a new client
   secret** and copy it at once: GitHub shows it only one time.

## GitHub App (alternative)

Same name, homepage and callback URL as above, and also:

- **Expire user authorization tokens**: on. Keycloak uses the token once, during sign-in,
  to read the profile and email, and does not keep it.
- **Webhook → Active**: off.
- **Permissions → Account permissions → Email addresses: Read-only**. Without it Keycloak
  cannot read the email. Leave every other permission at *No access*.
- **Where can this GitHub App be installed?** *Only on this account* is fine: any GitHub
  user can still sign in.

Then copy the **Client ID** and generate a **client secret**, as above.

## Put the credentials in the stack

In `deploy/.env` on the VM (production) or `deploy/.env.e2e` (local stack):

```
GITHUB_CLIENT_ID=...
GITHUB_CLIENT_SECRET=...
```

Never commit these files or paste the secret into chats or issues.

Keycloak reads these values **only when it creates the realm**, on the first start with
an empty database. To change them on a running stack, either update the provider in the
Keycloak admin console (*Identity providers → github*, see [deploy.md](deploy.md) for how
to reach it), or start over with an empty database.

## Check

Open the site, click **Sign in**: you go to GitHub, which asks to authorize "Pepper Learn",
then come back signed in. If GitHub says *redirect_uri is not associated with this
application*, the callback URL in the app does not match the address you opened.
