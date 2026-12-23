# Security Policy · 安全策略

## Reporting a Vulnerability / 报告安全漏洞

**Please do NOT open a public GitHub Issue for security vulnerabilities.**

- For vulnerabilities in **Web# Studio web apps** (XSS, SVG/HTML/Markdown/Office/PDF preview sanitization bypasses, OAuth/local storage issues):
  👉 https://github.com/vexpaer/websharp-studio/security/advisories/new
- For vulnerabilities in the **Web# native runtime, browser extension, OS sandbox, or Protocol v2 SDK**:
  👉 https://github.com/vexpaer/WebSharp/security/advisories/new

## Security Notes / 安全说明

- All Studio apps are built as zero-CDN single-file HTML bundles and run in pure browser mode by default.
- API keys entered in Custom API mode are kept in memory for the current tab only; OAuth PKCE uses user-supplied OAuth Client IDs with no bundled third-party client credentials.
- Desktop Computer Use in `agent.html` is strictly gated on explicit `unsandboxed` mode enabled by the user in the Web# Extension Dashboard.
