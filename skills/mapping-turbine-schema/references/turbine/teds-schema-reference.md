# Turbine schema (TEDS): reference notes

The field tables live in the Swimlane Turbine User Guide. This file is a short summary;
always check keys against the live page.

| Topic | Page |
|-------|------|
| Naming, compliance, integration | [Working with Turbine Schema](https://docs.swimlane.com/turbine-user-guide/working-with-turbine-schema) |
| Classic SOC | [Turbine Schema Reference (Classic SOC)](https://docs.swimlane.com/turbine-user-guide/turbine-schema-reference-classic-soc) |
| AI SOC | [Turbine Schema Reference (AI SOC)](https://docs.swimlane.com/turbine-user-guide/turbine-schema-reference-ai-soc) |
| VRM | [Turbine Schema Reference (VRM)](https://docs.swimlane.com/turbine-user-guide/turbine-schema-reference-vrm) |

To read a page as plain text, append `.md` to its URL (for example
`https://docs.swimlane.com/turbine-user-guide/turbine-schema-reference-vrm.md`).
The full page index is `https://docs.swimlane.com/llms.txt`.

## Naming (wire-format JSON)

Per Working with Turbine Schema:

- Use lowercase attribute names.
- Separate words with underscores, not spaces, camelCase or hyphens.
- Use the exact keys from the bundle reference (case-sensitive).

Examples: `alert_uid`, `alert_title`, `alert_created_timestamp`, `raw_alert`,
`alert_mitre_attack_tactic_technique`.

Docs tables may show human-readable names with spaces; the payloads you emit use the underscore keys.
`alert_uid` and `raw_alert` are required on an Alert; `raw_email` is required on an Email.

## Classic SOC

Focus: the SOC solutions bundle (alerts, email, observables, phishing, alert triage ingestion,
cloud storage query).

Representative objects (not exhaustive):

- Alert: SIEM or XDR alerts with title, description, severity, timestamps, impacted hosts, IPs and users,
  risk score, permalink, rules, MITRE tactic and technique, `observables`, and `raw_alert` (required).
- Email: message id, from, to, cc, bcc, reply-to, subject, bodies, timestamps, headers, MIME parts,
  `observables`, and `raw_email`.
- Observable, Enrichment, File, File Hash, Header, MIME Part, Detection Rule, Attack, Tactic, Technique,
  Error, Status, User, Content, Simple Observable, Cloud Storage Query Input, Phishing Email Report.

Inputs on the page include Alert Triage Ingestion and Phishing Triage Email Ingestion.

Transformation pattern from the page: map vendor fields to Turbine keys (SID plus a prefix becomes
`alert_uid`, search name becomes `alert_title`) and keep the vendor blob under `raw_alert`.

## AI SOC

Focus: the AI SOC solution, with extended alert and email models and ATT&CK and D3FEND fields.

The AI SOC Alert adds fields such as:

- `alert_priority`, distinct from severity, for triage ordering.
- `alert_organization_id`.
- Host and user context such as `alert_host_criticality`, plus raw host and user data,
  command lines and supporting evidence.
- `alert_entities`, a structured array (processes, registry keys, network connections).
- `mitre_d3fend_techniques` (string array), also on Email.

The AI SOC Email adds email authentication and sender analysis: SPF, DMARC and DKIM checks and results,
return path, MTA, sender versus from, sender domain and IP, and D3FEND techniques.

Shared sub-objects (Observable, Enrichment, File, File Hash, Header, MIME Part, Detection Rule, Attack,
Tactic, Technique, Content, Error, Status, User, Simple Observable, Cloud Storage Query Input) are
defined on the Classic SOC page. The AI SOC page defers to it for their full field lists.

## VRM (vulnerability response management)

Focus: findings from vulnerability scanners (Tenable, Qualys, Rapid7), asset inventory,
remediation tracking and ITSM tickets.

Objects:

- Vulnerability Finding: CVE or vendor id, status, references, dates, CVSS, EPSS, CWE and CPE fields,
  exploit intelligence, asset identifiers, scan metadata, raw and normalized risk scores,
  remediation and exception fields, and the raw scanner JSON.
- Enriched Vulnerability Finding: the finding plus asset context (criticality, zone, remediation owner).
- Asset: identifiers, hostnames, IPs, MACs, OS, owner, criticality, zone, compensating controls,
  risk scores, SBOM.
- Remediation Item: inputs and outputs for creating and checking ITSM tickets.
- Ticket: the ITSM response (ticket id, status, timestamps, messages).

The VRM page includes a remediation ticket workflow example (create, poll status, closed).

## Choosing a bundle

| Question | If yes |
|----------|--------|
| Scanner output, assets and remediation tickets? | VRM |
| Email authentication or AI SOC contracts? | AI SOC (with Classic SOC for shared sub-objects) |
| Classic alert triage, email or observable enrichment without the AI SOC extras? | Classic SOC |

When in doubt, open the page and match the object name and field table to your connector or app contract.
