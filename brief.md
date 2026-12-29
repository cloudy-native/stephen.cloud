User: design a minimal JIRA clone with AI as the main feature. use it for all project-related tasks that humans do now. list features and AI innovation. design the serverless stack to support it.
Model: # Product: **Relay**

**An AI project operator with a minimal issue tracker attached.** People provide goals, constraints, and approvals; Relay continuously turns conversations and delivery activity into an updated backlog, plan, risk report, and stakeholder communication.

The board remains the source of truth, but the primary interface is an AI command bar—not forms and ticket grooming.

## 1. Minimal product features

| Area | MVP functionality |
|---|---|
| Work management | Projects, epics, tasks, bugs, subtasks, dependencies, priorities, estimates, assignees, dates, labels, and simple configurable statuses |
| Planning | Backlog, Kanban board, cycles/sprints, team capacity, goals, and a basic milestone view |
| Collaboration | Comments, mentions, attachments, decision log, notifications, and activity history |
| Personal workspace | “My work,” “Waiting on me,” AI approval inbox, and daily briefing |
| Project visibility | Health summary, blocked work, scope changes, throughput, milestone risk, and recent decisions |
| Search and memory | Keyword and semantic search across work items, documents, comments, and connected conversations—with source citations |
| Integrations | Slack and GitHub initially; Jira/CSV import; email ingestion; generic webhooks |
| Administration | Organizations, teams, RBAC, audit log, retention settings, and per-action AI autonomy controls |
| Developer platform | REST API, webhooks, and idempotent AI/tool endpoints |

**Deliberately excluded initially:** marketplace, complex workflow designer, custom-field explosion, time tracking, whiteboards, advanced portfolio finance, and a full documentation suite.

### Primary experience

A persistent command box accepts requests such as:

> “Turn this customer call into work, fit it into the next cycle without moving the launch date, and draft an update for stakeholders.”

Relay produces a proposed work graph and plan, identifies trade-offs, requests approval where necessary, executes the changes, and monitors the outcome.

---

## 2. AI automation of project work

| Human project task today | Relay behavior | Default control |
|---|---|---|
| Intake and triage | Converts email, Slack, meeting notes, and bug reports into structured work; deduplicates, classifies, links evidence, and asks missing questions | Automatic for drafts and low-risk labels |
| Backlog refinement | Writes problem statements, acceptance criteria, subtasks, test considerations, and estimate ranges using comparable historical work | Human approval for scope |
| Prioritization | Ranks work against goals, customer impact, deadlines, dependencies, and available capacity | Human decides material trade-offs |
| Sprint and release planning | Generates several feasible plans, exposes assumptions, and continuously replans when scope or capacity changes | Approval before committing the plan |
| Assignment | Recommends owners using explicit skills, availability, workload, and continuity—not inferred personality or productivity scores | Approval initially |
| Status tracking | Infers progress from PRs, deployments, comments, and completed dependencies; updates stale items and requests clarification only when signals conflict | Automatic, reversible updates |
| Standups and follow-ups | Replaces routine status meetings with an exception-based digest: changes, blockers, decisions needed, and owners | Automatic |
| Risk management | Detects blocked dependencies, scope growth, stale work, and likely milestone slippage; proposes mitigations | Automatic alerts; approval for plan changes |
| Stakeholder communication | Produces audience-specific updates grounded in actual work and decisions | Draft until sending is delegated |
| Release management | Generates release notes, rollout checklists, unresolved-risk summaries, and support handoffs | Approval for external publication |
| Retrospectives | Identifies recurring bottlenecks and scope patterns, then proposes measurable process experiments | Team approves experiments |
| Knowledge management | Maintains project memory, decision history, and cited answers to questions such as “Why did we choose this approach?” | Automatic |

## 3. Differentiating AI capabilities

1. **Living work graph**  
   Work items, goals, people, repositories, documents, decisions, and customer evidence form one connected graph. AI answers and plans are based on this graph rather than isolated tickets.

2. **Goal-to-plan compiler**  
   A goal becomes epics, tasks, dependencies, milestones, acceptance criteria, and communication drafts. When reality changes, Relay computes a minimal plan diff instead of rewriting everything.

3. **Evidence-bound autonomy**  
   Every material AI statement includes citations, assumptions, and confidence. Every mutation produces a receipt showing the reason, source evidence, exact diff, tool calls, and an undo action.

4. **Delegation ladder**  
   Each capability can be set to **Observe → Draft → Act with approval → Autopilot**. For example, summaries can run autonomously while bulk reassignment or external announcements still require approval.

5. **Probabilistic planning and simulation**  
   Deterministic services calculate capacity and dependencies; historical throughput supports forecast ranges. Users can ask what-if questions such as “What happens if we lose one engineer for two weeks?” without receiving false-precision estimates.

6. **Organizational memory**  
   Relay learns explicit team conventions and decisions, reducing repeated clarification while allowing users to inspect, correct, and expire stored memories.

---

# 4. Serverless architecture

## High-level design

```text
React web app
    |
CloudFront + S3
    |
API Gateway ---- Cognito
    |
Lambda API / command handlers ---- PostgreSQL + pgvector
    |                                  |
    |                                  +-- Work graph and audit records
    |
    +---- S3: attachments, raw events, exports
    |
EventBridge + Scheduler
    |
    +---- SQS ingestion queues ---- Lambda workers
    |
    +---- Step Functions agent workflows
              |
              +-- Context retrieval and permission filtering
              +-- Model gateway -> Amazon Bedrock
              +-- Policy engine
              +-- Approval inbox / task tokens
              +-- Typed tools -> transactional command handlers
```

## Stack choices

| Layer | Choice | Rationale |
|---|---|---|
| Frontend | React, TypeScript, Vite, hosted on S3 behind CloudFront | Small operational footprint; board and approval UI can be a static SPA |
| Authentication | Amazon Cognito with MFA; OIDC/SAML for enterprise tiers | Managed identity without building an auth service |
| API | API Gateway HTTP API and Lambda, organized as a modular monolith | Avoids premature microservices; start with polling before adding WebSockets |
| System of record | Aurora Serverless v2 PostgreSQL with `pgvector` | Transactions for work items, relational dependencies, full-text search, and vector retrieval in one system |
| Database access | Lambda command handlers with RDS Proxy and optimistic concurrency checks | Controlled connections and protection against AI overwriting concurrent human edits |
| Files and ingestion | S3 for attachments, exports, raw webhook payloads, and large documents | Cheap durable storage and replayable ingestion |
| Domain events | EventBridge; EventBridge Scheduler for proactive reviews | Drives status updates, notifications, planning checks, and memory maintenance |
| Background work | SQS with visibility timeouts, idempotency keys, and dead-letter queues | Handles webhook bursts, document processing, and model failures without losing work |
| Agent orchestration | Step Functions Standard | Durable long-running plans, retries, approval callbacks, and auditable execution history |
| AI | Amazon Bedrock behind an internal model-gateway Lambda | Routes extraction to cheaper models and complex planning to stronger models; supports structured outputs and model substitution |
| Secrets | Secrets Manager and KMS | Protects integration credentials and encrypts sensitive data |
| Notifications | Slack/Teams connectors and SES for email | Reuses existing communication channels |
| Operations | CDK or SST, GitHub Actions, CloudWatch, X-Ray/OpenTelemetry | Repeatable deployment and traces across API, queues, workflows, and model calls |
| Edge protection | AWS WAF, per-tenant quotas, and Lambda concurrency limits | Reduces abuse and noisy-neighbor risk |

Start in **one region**, with one database and a small number of Lambda functions. Add OpenSearch, dedicated read models, or additional regions only when measured scale requires them.

## Core data model

`Tenant`, `User`, `Team`, `Project`, `Goal`, `WorkItem`, `Dependency`, `Cycle`, `Comment`, `Document`, `Decision`, `Event`, `Integration`, `AgentRun`, `Approval`, and `Embedding`.

Important records:

- **WorkItem:** parent, status, priority, estimate range, assignee, dates, version, and source links.
- **Event:** append-only history of human and AI actions.
- **AgentRun:** context references, model/prompt version, structured plan, tool calls, token usage, cost, and outcome.
- **Approval:** proposed diff, risk level, approver, expiration, and execution result.

Every tenant-owned row includes `tenant_id`; PostgreSQL row-level security provides defense in depth.

---

# 5. Safe AI execution path

1. Authenticate the request and determine effective permissions.
2. Retrieve only tenant- and ACL-eligible context; treat retrieved text as untrusted data, not instructions.
3. Have the model return a schema-validated plan using allowlisted tools—never direct database access.
4. Run deterministic policy checks for permissions, action risk, bulk-change limits, and approval requirements.
5. Execute each approved command in a transaction with an idempotency key and optimistic version check.
6. Emit domain events, store the audit receipt, notify affected users, and support undo where feasible.

High-risk actions—deletion, bulk edits, external communication, changing committed dates, and altering goals—always require explicit approval until a workspace deliberately delegates them. Prompt-injection tests, retrieval-isolation tests, and AI regression evaluations should run in CI.

## 6. Practical delivery sequence

- **MVP 1:** Tracker, import, AI intake, cited project Q&A, natural-language work updates, and approval inbox.
- **MVP 2:** Slack/GitHub synchronization, automatic status maintenance, daily briefings, project health, and risk detection.
- **MVP 3:** Goal-to-plan generation, capacity scenarios, continuous replanning, and configurable autopilot.

Measure success by **accepted AI actions, rollback rate, manual coordination time saved, stale-work reduction, planning lead time, and forecast calibration**—not by the number of generated tickets or messages.
