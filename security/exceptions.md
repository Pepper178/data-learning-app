# Security exceptions

CI blocks a pull request on any **high** or **critical** finding from gitleaks, `pnpm audit`,
`pip-audit`, Semgrep or Trivy. A finding may be accepted only by adding a row here **and** the
matching ignore entry (for Trivy: `security/.trivyignore` with an `exp:` date). Expired rows are
removed or renewed with a fresh reason.

| ID     | Tool | Package / rule | Why it is accepted | Mitigation | Added | Expires |
| ------ | ---- | -------------- | ------------------ | ---------- | ----- | ------- |
| _none_ |      |                |                    |            |       |         |
