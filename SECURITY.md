# Security Policy

## Reporting a Vulnerability

If you discover a security vulnerability in this project, please report it
responsibly through **GitHub Private Vulnerability Reporting (PVR)**.

**To report**: Go to the [Security Advisories page](../../security/advisories/new)
and submit a new advisory.

Please **do not** open public issues for security vulnerabilities.

## Supported Versions

Only the latest published version receives security fixes. Always run the most
recent release — see the disclosure table below for the minimum version that
carries each fix.

## Published Advisories

All advisories are published on the
[Security Advisories page](https://github.com/ondata/ckan-mcp-server/security/advisories),
with the fix released to npm before publication.

| Published | Advisory | CVE | Severity | Fixed in | Issue |
|---|---|---|---|---|---|
| 2026-12-23 | [GHSA-pc6h-vm24-c8cf](https://github.com/ondata/ckan-mcp-server/security/advisories/GHSA-pc6h-vm24-c8cf) | requested | Medium | 0.4.155 | Response size cap enforced only after full buffering on the fetch (Workers) branch (incomplete fix of GHSA-q5gv) |
| 2026-12-17 | [GHSA-f8r8-9xc2-vf2c](https://github.com/ondata/ckan-mcp-server/security/advisories/GHSA-f8r8-9xc2-vf2c) | requested | High | 0.4.153 | Super-linear parse time in `sparql_query`'s SELECT check (regression of the GHSA-2j83 fix) |
| 2026-12-16 | [GHSA-2j83-v84p-hjfq](https://github.com/ondata/ckan-mcp-server/security/advisories/GHSA-2j83-v84p-hjfq) | requested | High | 0.4.152 | `sparql_query` advertised as read-only but executed SPARQL Update containing a `SELECT` subquery |
| 2026-12-10 | [GHSA-cgp2-8vrx-jghw](https://github.com/ondata/ckan-mcp-server/security/advisories/GHSA-cgp2-8vrx-jghw) | not requested | Low | 0.4.150 | Upstream HTTP reason phrase reflected in tool error messages — incomplete fix of CVE-2026-73844 |
| 2026-11-26 | [GHSA-3x8h-9fx2-x647](https://github.com/ondata/ckan-mcp-server/security/advisories/GHSA-3x8h-9fx2-x647) | requested | Medium | 0.4.147 | `sparql_query` reads SPARQL responses with no size limit (DoS) |
| 2026-11-26 | [GHSA-r5rr-xv9x-8mj8](https://github.com/ondata/ckan-mcp-server/security/advisories/GHSA-r5rr-xv9x-8mj8) | requested | Medium | 0.4.147 | Unsanitized portal fields in Markdown tool output (indirect prompt injection) — incomplete fix of CVE-2026-76895 |
| 2026-10-19 | [GHSA-w3gp-3hrh-v465](https://github.com/ondata/ckan-mcp-server/security/advisories/GHSA-w3gp-3hrh-v465) | requested | Medium | 0.4.130 | Quadratic shrink loop in `truncateJson` blocks the event loop (DoS via oversized portal response) |
| 2026-09-28 | [GHSA-279h-fmcr-4rwv](https://github.com/ondata/ckan-mcp-server/security/advisories/GHSA-279h-fmcr-4rwv) | requested | Medium | 0.4.128 | SSRF via redirect to an IP literal in `makeCkanRequest` (agent `lookup` skipped for IP literals) |
| 2026-08-20 | [GHSA-x32r-mh7g-q2rf](https://github.com/ondata/ckan-mcp-server/security/advisories/GHSA-x32r-mh7g-q2rf) | CVE-2026-92146 | Medium | 0.4.119 | SSRF guard missed IPv6 ranges embedding IPv4 (NAT64 / 6to4 / IPv4-compatible) |
| 2026-07-09 | [GHSA-vmrr-v4xp-42cx](https://github.com/ondata/ckan-mcp-server/security/advisories/GHSA-vmrr-v4xp-42cx) | CVE-2026-76812 | Critical | 0.4.112 | Unauthenticated remote SSRF to cloud metadata → IAM credential theft |
| 2026-07-09 | [GHSA-38f8-m897-jm7w](https://github.com/ondata/ckan-mcp-server/security/advisories/GHSA-38f8-m897-jm7w) | CVE-2026-76811 | High | 0.4.112 | SSRF in `sparql_query` / fetch-based paths via unvalidated redirects and DNS rebinding |
| 2026-07-09 | [GHSA-q5gv-wppg-53fv](https://github.com/ondata/ckan-mcp-server/security/advisories/GHSA-q5gv-wppg-53fv) | CVE-2026-76813 | High | 0.4.112 | Denial of service via unbounded response buffering and synchronous decompression |
| 2026-07-09 | [GHSA-83x6-42hr-jc76](https://github.com/ondata/ckan-mcp-server/security/advisories/GHSA-83x6-42hr-jc76) | CVE-2026-73845 | Medium | 0.4.112 | MQA server allowlist bypass via unanchored regex (`isValidMqaServer`) |
| 2026-07-09 | [GHSA-78x9-fhhx-v2g6](https://github.com/ondata/ckan-mcp-server/security/advisories/GHSA-78x9-fhhx-v2g6) | CVE-2026-73846 | Medium | 0.4.112 | Cache-key canonicalization collision enables cache confusion / poisoning |
| 2026-07-09 | [GHSA-3369-fmrv-vh4j](https://github.com/ondata/ckan-mcp-server/security/advisories/GHSA-3369-fmrv-vh4j) | CVE-2026-76896 | Medium | 0.4.112 | Second-order SSRF: destination derived from attacker-controlled dataset metadata |
| 2026-07-09 | [GHSA-c499-9f77-93m8](https://github.com/ondata/ckan-mcp-server/security/advisories/GHSA-c499-9f77-93m8) | CVE-2026-76895 | Medium | 0.4.112 | Portal-controlled fields emitted verbatim in tool output (injection) |
| 2026-07-09 | [GHSA-v3j5-c4v8-4pjr](https://github.com/ondata/ckan-mcp-server/security/advisories/GHSA-v3j5-c4v8-4pjr) | CVE-2026-76897 | Medium | 0.4.112 | HTTP transport does not validate `Origin`/`Host` on `/mcp` (DNS rebinding) |
| 2026-07-09 | [GHSA-6f9w-9hf2-5rg3](https://github.com/ondata/ckan-mcp-server/security/advisories/GHSA-6f9w-9hf2-5rg3) | CVE-2026-73844 | Low | 0.4.112 | Information disclosure via verbose error reflection |
| 2026-07-09 | [GHSA-vqff-r82h-9crc](https://github.com/ondata/ckan-mcp-server/security/advisories/GHSA-vqff-r82h-9crc) | CVE-2026-76894 | Low | 0.4.112 | DataStore Table UI resource does not validate `postMessage` origin |
| 2026-06-22 | [GHSA-798p-78g2-v556](https://github.com/ondata/ckan-mcp-server/security/advisories/GHSA-798p-78g2-v556) | CVE-2026-61612 | Medium | 0.4.108 | SSRF via DNS name → internal IP — incomplete fix of CVE-2026-53509 |
| 2026-05-31 | [GHSA-g84h-j7jj-x32p](https://github.com/ondata/ckan-mcp-server/security/advisories/GHSA-g84h-j7jj-x32p) | CVE-2026-53509 | Medium | 0.4.106 | Fix bypass of CVE-2026-33060 |
| 2026-03-16 | [GHSA-3xm7-qw7j-qc8v](https://github.com/ondata/ckan-mcp-server/security/advisories/GHSA-3xm7-qw7j-qc8v) | CVE-2026-33060 | Medium | 0.4.85 | SSRF via `base_url` allows access to internal networks |

Versions 0.4.109 to 0.4.111 were never released (no tag, nothing on npm): the fixes for the advisories published on 2026-07-09 first shipped in 0.4.112, which is the version their records give.

`GHSA-pc6h-vm24-c8cf`, `GHSA-f8r8-9xc2-vf2c`, `GHSA-2j83-v84p-hjfq`, `GHSA-3x8h-9fx2-x647`, `GHSA-r5rr-xv9x-8mj8`,
`GHSA-w3gp-3hrh-v465` and `GHSA-279h-fmcr-4rwv` have a CVE requested; GitHub had not assigned an ID at the
time of writing. No CVE was requested for `GHSA-cgp2-8vrx-jghw` (Low). Every other
published advisory carries one.
