# Security policy

## Reporting a vulnerability

Please report security problems **privately** through GitHub:
[Report a vulnerability](https://github.com/Pepper178/data-learning-app/security/advisories/new)
(Security tab → _Report a vulnerability_). Do not open a public issue.

Include what you found, how to reproduce it, and what an attacker could do with it. You will
get an answer within 7 days. Fixes for high and critical problems ship before anything else;
you are credited in the advisory unless you prefer not to be.

## Scope

In scope: this repository's code and images, and the hosted site at `learn.<domain>`
(the web app, `/api/*` and the sign-in pages under `/auth/*`).

Out of scope: Cloudflare, GitHub and other third-party services the site uses; findings that
need a compromised device or browser; missing best-practice headers without a working attack;
reports from automated scanners without a demonstrated impact.

## Testing rules

- Use your own accounts only. Never access, change or delete another learner's data.
- No denial-of-service, load testing, brute force or spam. Keep automated requests slow
  (the API rate-limits each client).
- Stop and report as soon as you can show the problem; do not keep exploring.

Good-faith research within these rules is welcome, and we will not take action against it.

## Supported versions

Only the current `main` branch (the version deployed to the site) gets security fixes.
