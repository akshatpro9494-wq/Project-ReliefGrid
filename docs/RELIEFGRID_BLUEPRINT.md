# RELIEFGRID — P0: MASTER ARCHITECTURE AND ENGINEERING BLUEPRINT

> **Product Tagline:** *ReliefGrid — Every resource. Where it's needed. When it's needed.*  
> **Phase:** P0 — Architecture, Requirements Engineering, Algorithm Design, Implementation Planning & Acceptance Criteria  
> **Document Status:** Authoritative Specification (v1.0.0)  
> **Target Deployment Context:** Indian Districts, Municipalities, State/District Disaster Management Authorities (SDMAs/DDMAs), NGOs, and Authorized Humanitarian Organizations  

---

## Table of Contents

For current P3 status and verification evidence, see the [P3 release report](./P3_FINAL_PRODUCTION_RELEASE_REPORT.md). The design and acceptance requirements below provide historical context.

1. [Executive Summary](#1-executive-summary)
2. [Problem Statement & Product Scope](#2-problem-statement--product-scope)
3. [Core Engineering Principles & Operational Guardrails](#3-core-engineering-principles--operational-guardrails)
4. [Functional Requirements (`FR-*`)](#4-functional-requirements)
5. [Non-Functional Requirements (`NFR-*`)](#5-non-functional-requirements)
6. [User Personas, Portals & RBAC Permissions](#6-user-personas-portals--rbac-permissions)
7. [System Architecture & Technology Stack](#7-system-architecture--technology-stack)
8. [Firebase Infrastructure Architecture](#8-firebase-infrastructure-architecture)
9. [Database Architecture & Entity-Relationship Diagram](#9-database-architecture--entity-relationship-diagram)
10. [Security Architecture & Access Control (`SEC-*`)](#10-security-architecture--access-control)
11. [Privacy & Humanitarian Data Protection](#11-privacy--humanitarian-data-protection)
12. [API Architecture & Contracts](#12-api-architecture--contracts)
13. [Operational Lifecycle State Machines](#13-operational-lifecycle-state-machines)
14. [Mathematical Allocation Models & Algorithm Pseudocode (`ALG-*`)](#14-mathematical-allocation-models--algorithm-pseudocode)
15. [Transactional Duplication Prevention & Concurrency Control](#15-transactional-duplication-prevention--concurrency-control)
16. [Offline-First & Synchronization Architecture (`OFF-*`)](#16-offline-first--synchronization-architecture)
17. [GIS & Geospatial Architecture](#17-gis--geospatial-architecture)
18. [Optional AI Integration Architecture](#18-optional-ai-integration-architecture)
19. [Analytics, Measurable Outcomes & Interoperability](#19-analytics-measurable-outcomes--interoperability)
20. [Operational Activation Controls & Simulation Policy](#20-operational-activation-controls--simulation-policy)
21. [Crisis Command UI/UX Design System, Performance & Accessibility (`UX-*`)](#21-crisis-command-uiux-design-system-performance--accessibility)
22. [Repository Architecture & Module Boundaries](#22-repository-architecture--module-boundaries)
23. [Testing & Verification Architecture (`TEST-*`)](#23-testing--verification-architecture)
24. [Deployment Strategy & CI/CD](#24-deployment-strategy--cicd)
25. [Originality & Competitive Analysis](#25-originality--competitive-analysis)
26. [Risk Register](#26-risk-register)
27. [P1 Implementation Sequence for ChatGPT Work](#27-p1-implementation-sequence-for-chatgpt-work)
28. [P1 Acceptance Matrix](#28-p1-acceptance-matrix)
29. [P2 Acceptance Matrix](#29-p2-acceptance-matrix)
30. [External Prerequisites & Explicit Limitations](#30-external-prerequisites--explicit-limitations)
31. [Requirements Traceability Matrix](#31-requirements-traceability-matrix)

---

## 1. Executive Summary

**ReliefGrid** is an offline-resilient, transactionally safe humanitarian disaster-relief coordination and resource-management platform designed for Indian district administrations, municipal bodies, NGOs, approved suppliers, and verified volunteers. During floods, earthquakes, cyclones, heatwaves, landslides, and other officially recognized emergencies, independent relief actors frequently lack shared visibility into verified needs, warehouse inventory, active supply commitments, and last-mile distributions—causing oversupplied zones alongside severe shortages elsewhere.

ReliefGrid resolves this coordination gap through five role-isolated portals (**Citizen**, **Volunteer**, **NGO**, **Supplier**, and **Administrator & Incident Coordinator**), an auditable **Supply-to-Distribution Chain** that distinguishes pledges from warehouse stock and warehouse receipt from community distribution, a **concurrency-safe Firestore transactional reservation engine** that prevents duplicate commitments and negative inventory, and a **transparent, fairness-constrained allocation engine** built on the baseline unmet-demand equation $U = \max(0, R - D - C)$.

### Architectural Highlights & Key Decisions

| Decision Area | Selected Architecture | Rationale | Classification |
| :--- | :--- | :--- | :--- |
| **Frontend & PWA** | React 18 + TypeScript + Vite + Tailwind CSS + IndexedDB + Workbox SW | Fast mobile-first bundles, strict domain typing, offline queue persistence | **Mandatory (P1)** |
| **Backend & Compute** | Vercel Serverless Functions (Node.js 20 LTS) + Zod validation | Zero-ops serverless scaling; enforces atomic Admin SDK transactions & RBAC outside client trust | **Mandatory (P1)** |
| **Auth & Database** | Firebase Authentication + Cloud Firestore `(default)` database | Real-time listeners, offline persistence, native cross-service Storage rule support via `(default)` DB | **Mandatory (P1)** |
| **Object Storage** | Private Firebase Storage (subject to Blaze billing provisioning) | Signed/rule-gated photo uploads with EXIF stripping; explicitly flagged as external billing prerequisite | **Mandatory (if provisioned)** |
| **GIS & Mapping** | MapLibre GL JS + OpenFreeMap (primary) / Protomaps `.pmtiles` (fallback) + geohash indexing | Zero per-view licensing fees, vector rendering, offline/low-bandwidth resilience, OSM attribution | **Mandatory (P1)** |
| **Allocation Engine** | Deterministic Priority-Fairness Heuristic (baseline) + HiGHS/LP-MILP solver (server-side optional/advanced) | Deterministic, explainable, <50ms baseline execution with infeasibility & uncertainty reporting | **Mandatory (P1)** |
| **AI Assistance** | Provider-agnostic optional adapter (disabled by default; core operates with zero keys) | Assists duplicate review, translation drafts, and report extraction under strict human approval | **Optional Enhancement** |
| **Design System** | **Crisis Command** (Midnight `#101C28`, Slate `#25394A`, Amber `#F4B942`, Red `#E56860`, Emerald `#32B88A`, Cloud `#F2F5F7`) | High-contrast, calm, WCAG 2.2 AA compliant operational clarity refined in P2 | **Baseline P1 / Flagship P2** |

### Delivery Phases

- **P0 (Google Antigravity — Current):** Authoritative specification (`RELIEFGRID_BLUEPRINT.md`). No application source code, dependencies, or cloud provisioning.
- **P1 (ChatGPT Work):** Full functional implementation in a single canonical GitHub repository + Vercel project, genuine Firebase Auth/Firestore/Storage integration, allocation math, transactional concurrency safety, offline sync, bilingual UI (`en`/`hi`), security rule & Playwright verification.
- **P2 (Google AI Studio):** Visual, motion, responsiveness, and accessibility elevation using the **Crisis Command** design system on the exact P1 repository without altering domain logic, backend contracts, or security rules.

---

## 2. Problem Statement & Product Scope

### 2.1 Operational Problem Statement

In Indian district and municipal disaster responses, relief operations span District Disaster Management Authorities (DDMAs), municipal wards, local and national NGOs, community kitchens, private donors, and spontaneous volunteers. Without a shared transactional ledger:

1. **Fragmented Visibility:** Agencies lack a unified Common Operating Picture of affected wards/zones, verified humanitarian needs, warehouse inventories, and relief centre occupancy.
2. **Duplicate Commitments & Blind Spots:** Two NGOs may commit food packets to the same accessible roadside camp while remote waterlogged hamlets receive nothing.
3. **Pledge-vs-Stock Confusion:** Unverified verbal pledges or goods still in transit are mistakenly counted as available inventory or delivered aid.
4. **Warehouse-vs-Last-Mile Conflation:** Supplies arriving at a staging warehouse are counted as "relief delivered to survivors" even before last-mile distribution occurs.
5. **Connectivity Fragility:** Field teams operating in flood- or cyclone-affected districts experience intermittent 2G/3G/4G connectivity; web apps that fail offline lose field updates or cause double-submissions upon reconnect.

### 2.2 Supported Incident Types

ReliefGrid supports coordination for officially recognized emergencies:
- Floods and urban waterlogging
- Earthquakes
- Severe storms and cyclones
- Heatwaves
- Landslides
- Other officially recognized civil emergencies declared or acknowledged by authorized authorities

### 2.3 Explicit Product Positioning & Scope Exclusions

ReliefGrid is strictly a **humanitarian logistics, physical resource coordination, and authorized volunteer management platform**.

| ReliefGrid IS | ReliefGrid IS NOT |
| :--- | :--- |
| A coordination ledger for verified physical relief supplies and approved volunteers | An emergency dispatch replacement (112 / SDRF / NDRF / Police / Fire / Ambulance) |
| A human-in-the-loop decision-support system for coordinators | An autonomous rescue decision or triage system |
| A logistics & inventory visibility platform with atomic reservations | A medical diagnosis, EHR, or clinical telemedicine platform |
| A bilingual (`en`/`hi`) low-friction portal for citizen assistance requests | A social media feed, unverified rumor aggregator, or public chat room |
| A physical resource pledge & consignment tracker | A financial fundraising, UPI/payment gateway, or stored-value wallet |
| A privacy-preserving, zone-scoped coordination tool | An unrestricted survivor-location or biometric surveillance platform |

---

## 3. Core Engineering Principles & Operational Guardrails

Every engineering decision in P1 and P2 must uphold these non-negotiable invariants:

1. **Correctness Before Aesthetics:** Transactional inventory math, unit integrity, and authorization checks take precedence over UI polish.
2. **Humanitarian Safety Before Automation:** No AI model or optimization solver may independently declare incidents, approve dispatches, assign hazardous tasks, or determine life-critical eligibility.
3. **Never Assume Zero Demand from Missing Data:** Absence of reports from an offline or cut-off zone must be surfaced as an **unassessed / stale-data uncertainty**, never rendered as `demand = 0`.
4. **Never Treat Unverified Citizen Reports as Confirmed Requirements:** Citizen assistance requests enter a review/aggregation pipeline (`submitted` → `under_review`) and only adjust authoritative demand $R$ after coordinator/NGO verification.
5. **Never Fabricate Operational Statistics or Entities:** Dashboards must report exact verified counts. Simulation data must be strictly isolated and labeled; production must never show fictional disasters, NGOs, or volunteers.
6. **Honest Operational Readiness Reporting:** `/api/health` and admin readiness panels must distinguish *configured env vars* from *verified live DB read/write* and *operational feature activation*.
7. **Least-Privilege & Default-Deny Authorization:** Platform admins cannot automatically inspect sensitive survivor PII across incidents without explicit incident-level operational assignment and audit logging.
8. **Reliable Operation Under Unstable Connectivity:** Field operations persist to IndexedDB with explicit sync state machines; offline actions never masquerade as server-confirmed allocations.
9. **Privacy by Design:** Zero Aadhaar numbers, zero biometrics, zero PII in URLs or QR payloads, EXIF metadata stripped client-side before upload.

---

## 4. Functional Requirements

Requirements are tagged by implementation mandate: **[MANDATORY]**, **[OPTIONAL]**, **[EXT-PREREQ]** (depends on external provisioning/legal sign-off), or **[FUTURE]** (post-P2).

| ID | Category | Requirement Description | Mandate |
| :--- | :--- | :--- | :--- |
| `FR-001` | Citizen Portal | Allow unauthenticated public browsing of officially `active`/`recovery` public incidents, public relief centres, and official emergency helplines (112, NDMA/SDMA). | **[MANDATORY]** |
| `FR-002` | Citizen Portal | Allow citizens to submit structured assistance requests (incident, general locality, resource category, quantity/description, optional photo, preferred contact, consent) with manual locality fallback when GPS is denied. | **[MANDATORY]** |
| `FR-003` | Citizen Portal | Provide citizen request status tracking via opaque tracking token (or auth session) and allow citizens to update or withdraw pending requests. | **[MANDATORY]** |
| `FR-004` | Citizen Portal | Display explicit disclaimer that submitting a request does not guarantee immediate aid and provide official emergency contacts for life-threatening situations. | **[MANDATORY]** |
| `FR-005` | I18n | Support instant runtime switching between English (`en`) and Hindi (`hi`) across all 5 portals with persisted user preference and Devanagari typography. | **[MANDATORY]** |
| `FR-006` | Volunteer Portal | Support volunteer registration with skills, language preferences, availability schedule, age-group eligibility (`18+` for field tasks), organization affiliation, and qualification document upload. | **[MANDATORY]** |
| `FR-007` | Volunteer Portal | Enforce qualification verification before permitting assignment to specialized/hazardous categories; forbid self-assignment to hazardous/rescue/medical tasks. | **[MANDATORY]** |
| `FR-008` | Volunteer Portal | Support assignment discovery, acceptance/decline, safety acknowledgements, task status updates, completion reporting, incident field reporting, and personal activity history. | **[MANDATORY]** |
| `FR-009` | NGO Portal | Support NGO onboarding applications; new organizations enter `pending_verification` and must never auto-verify upon signup. | **[MANDATORY]** |
| `FR-010` | NGO Portal | Allow verified NGOs to manage staff memberships, enroll in specific incidents, assess requirements, manage warehouses/inventory, commit supplies, propose allocations, dispatch consignments, and record last-mile distributions. | **[MANDATORY]** |
| `FR-011` | Supplier Portal | Allow suppliers to register, submit physical resource pledges (type, quantity, unit, condition, expiry, availability window, pickup/delivery preference), track commitments, and view supply history without any payment processing. | **[MANDATORY]** |
| `FR-012` | Admin/Coordinator | Separate `platform_admin` (org verification, global feature controls, system health) from `incident_coordinator` (incident lifecycle, zone management, requirement verification, allocation approval, conflict resolution). | **[MANDATORY]** |
| `FR-013` | Incident Lifecycle | Manage multi-incident lifecycle (`draft` → `under_verification` → `approved` → `active` → `recovery` → `closed` → `archived`) with GeoJSON boundaries, official reference numbers, and strict cross-incident isolation. | **[MANDATORY]** |
| `FR-014` | GIS | Render interactive MapLibre map showing affected zones, public relief centres, authorized warehouses, distribution points, aggregated requirements, verified road closures, shortages, clustering, and non-map tabular alternatives. | **[MANDATORY]** |
| `FR-015` | Requirements | Manage structured humanitarian requirements across 11 standardized resource categories with strict unit compatibility validation and recurring distribution periods. | **[MANDATORY]** |
| `FR-016` | Allocation Engine | Compute unmet demand $U = \max(0, R - D - C)$ and generate explainable allocation proposals respecting priority, expiry (FEFO), transport capacity, fairness, and accessibility constraints. | **[MANDATORY]** |
| `FR-017` | Duplication Guard | Execute atomic Firestore transactions with idempotency keys and optimistic version checks so concurrent approvals never exceed unmet demand $U$ or produce negative inventory. | **[MANDATORY]** |
| `FR-018` | Duplicate Requests | Detect potentially duplicate assistance requests using incident, area, category, period, and structured/semantic similarity; queue as coordinator review suggestions without auto-deletion. | **[MANDATORY]** |
| `FR-019` | Inventory | Maintain lot-level warehouse inventory (`onHand`, `reserved`, `available`, `incoming`, `dispatched`, `damaged`, `expired`) via an append-only movement ledger with FEFO preference. | **[MANDATORY]** |
| `FR-020` | Consignments & QR | Track end-to-end 15-step consignment lifecycle with opaque QR identifiers scannable via rear camera, webcam, or manual entry; require authenticated server validation for every state change. | **[MANDATORY]** |
| `FR-021` | Last-Mile Accounting | Strictly separate warehouse receipt (`delivered_to_warehouse`) from community distribution (`distributed_to_beneficiaries`); only accepted community distribution counts toward fulfilled relief metrics where applicable, and warehouse receipt never masks undistributed stock. | **[MANDATORY]** |
| `FR-022` | Relief Centres | Manage relief centres with responsible org, timestamped capacity/occupancy, accessibility facilities, operational status, and authorization-gated public visibility. | **[MANDATORY]** |
| `FR-023` | Offline Sync | Provide installable PWA with IndexedDB drafts, persistent sync queue, compressed media, exponential backoff, conflict detection, and clear 7-state sync indicators. | **[MANDATORY]** |
| `FR-024` | Operational Controls | Provide server-enforced feature toggles for 9 operational capabilities (public info, citizen requests, org onboarding, volunteer registration, pledges/commitments, allocations, dispatch, distribution, optional AI) plus emergency suspension switch. | **[MANDATORY]** |
| `FR-025` | Interoperability | Support CSV, JSON, GeoJSON, and UN OCHA 3W/4W-compatible exports and validated imports with data provenance metadata. | **[MANDATORY]** |
| `FR-026` | Optional AI | Support optional AI-assisted duplicate similarity, translation drafting, report extraction, and anomaly flagging; core workflows must function identically with AI disabled. | **[OPTIONAL]** |
| `FR-027` | Storage Media | Store supporting request photos and org verification documents in private Firebase Storage with rule-gated signed access. | **[EXT-PREREQ]** |
| `FR-028` | External Gov APIs | Direct bidirectional sync with NDMA/SDMA or state emergency feeds when official API credentials are authorized. | **[FUTURE]** |

---

## 5. Non-Functional Requirements

| ID | Attribute | Target Specification | Verification Method |
| :--- | :--- | :--- | :--- |
| `NFR-001` | Performance (Public Routes) | Mobile Lighthouse Performance $\ge 95$; LCP $\le 1.8\text{s}$; INP $\le 100\text{ms}$; CLS $\le 0.05$; initial JS transfer $\le 160\text{ KB}$ gzipped (excluding lazy MapLibre chunk). | Lighthouse CI + Web Vitals telemetry |
| `NFR-002` | Performance (Command Routes) | Operational map dashboard LCP $\le 2.5\text{s}$ on mid-tier Android/4G throttling; INP $\le 100\text{ms}$; smooth 60–165 Hz native refresh-rate rendering without artificial FPS caps. | Playwright trace + Lighthouse |
| `NFR-003` | Accessibility | WCAG 2.2 AA compliance; Lighthouse Accessibility $\ge 95$; full keyboard operability; screen-reader live regions; non-color-only status indicators; `prefers-reduced-motion` support. | axe-core + Playwright + manual keyboard/NVDA audit |
| `NFR-004` | Concurrency & Integrity | Zero negative inventory and zero over-allocation under 50 concurrent reservation requests on identical requirement/batch targets. | Emulator concurrency stress test |
| `NFR-005` | Offline Resilience | 100% of field forms (citizen request, delivery acknowledgement, distribution log, task status) persist across browser refresh/offline loss and reconcile idempotently on reconnect. | Playwright offline/network-drop tests |
| `NFR-006` | Scalability | Support $\ge 10$ concurrent incidents, $\ge 5,000$ inventory batches, $\ge 10,000$ GeoJSON/marker features via clustering and geohash bbox pagination without browser freeze. | Stress benchmark with synthetic dataset |
| `NFR-007` | Maintainability | Pure domain logic (`allocations`, `inventory`, `validation`, `fsm`) decoupled from React/Firebase SDK with $\ge 90\%$ unit test coverage. | Vitest coverage report |
| `NFR-008` | Cost Efficiency | Stay within Firebase Spark/low-tier Blaze and Vercel Hobby/Pro serverless budgets via query limits, composite indexes, marker clustering, and vector tile CDNs. | Query budget & index audit |

---

## 6. User Personas, Portals & RBAC Permissions

### 6.1 Role Taxonomy & Separation of Duties

| Role Identifier | Scope | Provisioning Authority | Key Restrictions |
| :--- | :--- | :--- | :--- |
| `public_anonymous` | Global public read + anonymous citizen request | Unauthenticated | Cannot read non-public zones, private warehouses, PII, or unapproved incidents |
| `citizen` | Own requests + public portal | Self-signup (Firebase Auth) | Cannot access volunteer/NGO/coordinator/admin data |
| `volunteer` | Profile + assigned/eligible incident tasks | Self-signup; qualifications verified by NGO Admin or Incident Coordinator | Cannot self-assign to hazardous/medical/rescue tasks; cannot view unapproved incidents |
| `org_staff` | Assigned NGO warehouses, inventory, consignments | Invited/provisioned by `org_admin` of verified org | Strictly isolated to own `organizationId` and enrolled `incidentIds` |
| `org_admin` | NGO onboarding, staff management, pledges, allocation proposals, dispatches | First user on approved `organizationApplication` or promoted by existing `org_admin` | Cannot verify own org; cannot approve own allocations globally |
| `supplier` | Own resource pledges & linked consignment tracking | Self-signup + coordinator/admin verification for live pledges | Cannot alter verified inventory totals or requirements; zero financial features |
| `incident_coordinator` | Scoped to explicitly assigned `incidentId`(s) | Assigned by `platform_admin` via `incidentMemberships` | Cannot access incidents they are not assigned to; cannot verify global orgs unless also `platform_admin` |
| `platform_admin` | Org verification, operational settings, coordinator provisioning, system health | Bootstrapped via CLI/Admin SDK script (`bootstrap-admin`) | **Zero automatic read access** to survivor PII, private citizen photos, or incident-specific sensitive records unless explicitly assigned to that incident with audit justification |

### 6.2 Five Application Portals & Capability Matrix

```
+-----------------------------------------------------------------------------------+
|                                RELIEFGRID PORTALS                                 |
+-------------------+-------------------+-------------------+-----------------------+
| 1. CITIZEN        | 2. VOLUNTEER      | 3. NGO            | 4. SUPPLIER           |
| - Public map/centres| - Skills & langs| - Onboarding/status| - Physical pledges   |
| - Request aid     | - Availability    | - Staff & incident| - Condition & expiry  |
| - Manual/GPS loc  | - Eligible tasks  |   enrollment      | - Pickup/delivery     |
| - Photo (EXIF-str)| - Safety ack      | - Inventory/FEFO  | - Consignment track   |
| - Status tracking | - Task updates    | - Proposals/QR    | - Supply history      |
| - EN / HI switch  | - Field incidents | - Distribution log| (No payments/wallets) |
+-------------------+-------------------+-------------------+-----------------------+
| 5. ADMINISTRATOR & INCIDENT COORDINATOR PORTAL                                    |
| - Platform Admin: Org verification, role/coordinator provisioning, feature flags  |
| - Incident Coordinator: Incident lifecycle, relief zones, requirement verification|
|   allocation approval, conflict/discrepancy/duplicate review, audit inspection    |
+-----------------------------------------------------------------------------------+
```

### 6.3 Cross-Portal Permission Matrix

| Capability / Resource | Citizen | Volunteer | Supplier | NGO Staff/Admin | Incident Coordinator | Platform Admin |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| Read public active incidents & public relief centres | R | R | R | R | R | R |
| Submit / update / withdraw own assistance request | CRUD (own) | — | — | — | R (incident) | — |
| Read raw citizen PII / request contact info | — | — | — | Only assigned delivery | Scoped to incident | **Denied** (unless assigned) |
| Manage NGO application & org profile | — | — | — | CRUD (own org) | R | Verify / Suspend |
| Manage warehouse & inventory batches | — | — | — | CRUD (own org) | R (incident) | — |
| Submit / withdraw supply pledges | — | — | CRUD (own) | CRUD (own org) | R / Approve | — |
| Verify humanitarian requirements ($R$) | — | — | — | Propose | **Approve/Verify** | — |
| Propose allocations | — | — | — | Create Proposal | Create / **Approve** | — |
| Approve allocations & reserve stock | — | — | — | — | **Approve (Server Tx)** | — |
| Dispatch / Handover / Receive consignment | — | Read assigned | Read linked | **Execute (Scoped)** | Override / Resolve | — |
| Record community distribution ($D_{dist}$) | — | Assist (if assigned) | — | **Execute (Scoped)** | Verify / Audit | — |
| Approve hazardous volunteer tasks | — | — | — | Org Admin (verified) | **Approve** | — |
| Toggle operational feature flags | — | — | — | — | — | **Execute (Audited)** |
| Inspect global system audit logs | — | — | — | Own org logs | Own incident logs | **Read Metadata** |

---

## 7. System Architecture & Technology Stack

### 7.1 High-Level System Architecture Diagram

```mermaid
flowchart TB
    subgraph Client["Client PWA (Browser / Mobile / Offline-Capable)"]
        UI["React 18 + TypeScript + Vite + Tailwind CSS\n(Crisis Command UI + i18next EN/HI)"]
        GIS["MapLibre GL JS\n(Vector Tiles + GeoJSON + Marker Clustering)"]
        IDB["IndexedDB (Dexie / idb)\nDrafts + Outbox Sync Queue + Safe Public Cache"]
        SW["Workbox Service Worker\nApp Shell + Static Assets Cache"]
        QR["QR Scanner / Generator\n(html5-qrcode / @zxing + qrcode)"]
        UI --> GIS
        UI --> QR
        UI <--> IDB
        UI <--> SW
    end

    subgraph TileCDN["Authorized Map Tile Providers"]
        OFM["OpenFreeMap Vector Tiles\n(Primary, OSM ODbL)"]
        PM["Protomaps .pmtiles CDN\n(Fallback / Self-Hosted Static)"]
    end

    subgraph Vercel["Vercel Serverless Layer (Node.js 20 LTS)"]
        API["/api/v1/* Serverless Handlers\n(Auth Verify + Zod + Rate Limit + Idempotency)"]
        ALLOC["Allocation & Matching Engine\n(Baseline Heuristic + Optional MILP)"]
        HEALTH["/api/health\n(Config vs Live DB vs Storage vs Flags)"]
        AI["Optional AI Adapter\n(Disabled unless key + flag active)"]
        API --> ALLOC
        API --> AI
    end

    subgraph Firebase["Dedicated Firebase Project (ReliefGrid)"]
        FAUTH["Firebase Authentication\n(Google + Email/Password + Custom Claims)"]
        FDB["Cloud Firestore (default DB)\n(Authoritative Operational State + Audit Logs)"]
        FST["Private Firebase Storage\n(EXIF-Stripped Request Photos & Org Docs)"]
    end

    GIS -.->|"HTTPS Vector Tiles"| OFM
    GIS -.->|"Fallback Range Req"| PM
    UI <-->|"Firebase Web SDK\n(Auth + Scoped Real-Time Reads)"| FAUTH
    UI <-->|"Scoped Read Listeners\n(Rules Enforced)"| FDB
    UI -->|"Signed / Rule-Gated Upload"| FST
    IDB -->|"Authenticated HTTPS\n(Idempotency-Key)"| API
    API -->|"Admin SDK\n(Atomic RunTransaction)"| FDB
    API -->|"Verify ID Tokens\n& Set Claims"| FAUTH
    API -->|"Verify / Signed URLs"| FST
```

### 7.2 Technology Stack & Trade-Off Evaluation

| Layer | Preferred Stack | Evaluated Alternative(s) | Architectural Rationale & Trade-Offs |
| :--- | :--- | :--- | :--- |
| **Frontend Framework** | React 18 + TypeScript + Vite | Next.js (App Router) | Vite + React SPA produces a clean static PWA bundle with deterministic Service Worker precaching and zero SSR hydration mismatch in offline mode. |
| **Styling** | Tailwind CSS + CSS Custom Properties | CSS Modules / MUI | Tailwind enables compact Crisis Command design tokens, zero runtime CSS-in-JS overhead (better INP/LCP), and easy P2 visual refinement without touching logic. |
| **Backend Compute** | Vercel Serverless Functions (Node.js 20 LTS) | Firebase Cloud Functions (Gen 2) | Vercel serverless functions co-locate with frontend deployment on the Hobby/Pro plan without requiring Firebase Blaze billing just to run API handlers; stateless design allows clean migration if needed. |
| **Database** | Cloud Firestore `(default)` | Supabase / PostgreSQL | Firestore offers native real-time `onSnapshot` operational updates, offline SDK caching, and `runTransaction` ACID guarantees; cross-service Firebase Storage rules natively bind to `(default)`. Trade-off: complex relational aggregations require denormalized summary counters updated inside transactions. |
| **GIS** | MapLibre GL JS + OpenFreeMap / Protomaps | Leaflet / Google Maps | MapLibre GL JS renders WebGL vector tiles smoothly at 60–165 Hz with native GeoJSON clustering and zero per-request Google Maps billing surprises. Leaflet is lighter for pure raster fallback but slower for 5k+ dynamic polygons/markers. |
| **Offline Storage** | IndexedDB (`idb`) + Workbox Service Worker | `localStorage` / Firestore offline persistence alone | Firestore's built-in persistence cannot safely queue complex multi-step REST/serverless calls with custom idempotency keys or hold compressed binary photo blobs for later upload. A dedicated IndexedDB Outbox guarantees explicit 7-state sync visibility. |
| **Validation** | Zod (shared `src/domain` schemas) | Yup / Joi | Shared TypeScript-first Zod schemas validate both client forms and Vercel serverless payloads identically. |
| **Testing** | Vitest + Playwright + Firebase Emulator Suite | Jest + Cypress | Vitest shares Vite's TS/ESM pipeline; Playwright natively tests offline network throttling, camera/geo permission denials, and mobile viewports; Firebase Emulator tests real Firestore & Storage rules locally. |

> **Dependency Availability Guardrail:** P1 must never assume a cloud service (e.g., Firebase Storage or AI APIs) is provisioned merely because its SDK is installed. All optional/billing-dependent integrations must check runtime availability and surface honest status in `/api/health` and UI readiness banners.

---

## 8. Firebase Infrastructure Architecture

### 8.1 Dedicated Environment Policy

ReliefGrid **must** operate in its own dedicated Firebase project (e.g., `reliefgrid-prod` and `reliefgrid-staging`), never silently reusing a Firebase project from another application.

### 8.2 Default vs. Named Firestore Database Decision

- **Mandatory Choice:** Use the **`(default)`** Firestore database.
- **Technical Justification:** Firebase Storage Security Rules (`firestore.get()` / `firestore.exists()`) bind to `(default)` by default and require explicit database pathing (`/databases/<db>/documents/...`) for named databases, which introduces tooling/emulator inconsistencies and cross-service IAM pitfalls. Using `(default)` ensures 100% parity between the Firebase Emulator Suite and production rules.
- **If a Named Database Is Ever Required:** Every `firestore.get()` in `storage.rules` must explicitly specify `/databases/<NAMED_DB_ID>/documents/...`, and Emulator startup flags plus Admin SDK `getFirestore(app, '<NAMED_DB_ID>')` must be updated in lockstep.

### 8.3 Credential Separation: Public SDK vs. Confidential Server Credentials

| Credential Class | Variables | Exposure Boundary |
| :--- | :--- | :--- |
| **Public Web SDK Config** | `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID` | Safe for client bundle; restricted by Firebase Auth Authorized Domains & Security Rules. |
| **Confidential Server Credentials** | `FIREBASE_ADMIN_PROJECT_ID`, `FIREBASE_ADMIN_CLIENT_EMAIL`, `FIREBASE_ADMIN_PRIVATE_KEY` (or JSON base64) | **Server-only** in Vercel encrypted Environment Variables. Never prefixed with `VITE_`; never committed to Git; never logged. |
| **Optional AI Credentials** | `AI_PROVIDER`, `AI_API_KEY` | **Server-only** in Vercel. Application must boot and pass all core tests when unset. |
| **Health / Internal Secrets** | `CRON_SECRET` / `BOOTSTRAP_ADMIN_SECRET` | **Server-only**; used solely for protected maintenance/bootstrap triggers. |

### 8.4 Authentication, Authorized Domains & Administrator Provisioning

1. **Enabled Auth Providers:**
   - **Google Authentication** (OAuth 2.0 via Firebase Auth) — primary for NGO staff, coordinators, volunteers, and admins.
   - **Email/Password** — fallback for organizations without Google Workspace accounts and emulator testing.
   - **Anonymous / Unauthenticated Access** — permitted only for public informational reads and citizen request submission with rate-limited verification/tracking token (optional Anonymous Auth upgradeable to full account).
2. **Production Authorized Domains:** Configure Firebase Auth → Settings → Authorized Domains with exact production Vercel domain (`reliefgrid.vercel.app` / custom domain) and `localhost` for dev; disallow wildcard preview origins unless explicitly added for staging.
3. **Bootstrap Administrator Provisioning (Zero Self-Escalation):**
   - No UI endpoint or client call may grant `platform_admin`.
   - Initial `platform_admin` is provisioned via an out-of-band CLI script (`scripts/bootstrap-admin.ts`) executed by an operator holding Firebase Admin SDK credentials, setting both Firebase Auth custom claim `{ platformRole: 'platform_admin' }` and `users/{uid}` + `auditLogs` entry.
   - Subsequent `platform_admin` additions or revocations require an existing `platform_admin` calling `POST /api/v1/admin/roles` with mandatory reason and audit log.

### 8.5 Emulator Suite Configuration

`firebase.json` must configure local emulators for deterministic offline development and CI testing:
- **Auth Emulator:** `127.0.0.1:9099`
- **Firestore Emulator:** `127.0.0.1:8080`
- **Storage Emulator:** `127.0.0.1:9199`
- **Emulator UI:** `127.0.0.1:4000`
- **Rules files:** `firestore.rules`, `firestore.indexes.json`, `storage.rules`

### 8.6 External Billing & Provisioning Prerequisites

- **Cloud Firestore & Firebase Auth:** Available on Firebase Spark (free) tier within daily quota limits (50k reads, 20k writes, 20k deletes/day).
- **Cloud Storage for Firebase:** Typically requires upgrading the Firebase project to the **Blaze (pay-as-you-go)** plan before bucket provisioning is enabled in newer GCP/Firebase projects. **Do not assume billing authorization.** If Storage is unprovisioned, `/api/health` must report `storage: "unprovisioned_or_unavailable"` and photo upload UI must gracefully disable attachments while keeping all core text/numeric workflows 100% functional.

---

## 9. Database Architecture & Entity-Relationship Diagram

### 9.1 Architectural Design Trade-Offs

- **Flat Top-Level Collections vs. Deep Subcollections:** Use top-level collections linked by `incidentId` and `organizationId` with deterministic composite document IDs (e.g., `organizationMembers/{orgId}_{uid}`, `incidentMemberships/{incidentId}_{uid}`) so security rules perform at most **1–2 `get()` calls** (well under Firestore's 10/20 `get()` call limits) and collection-group index overhead is avoided.
- **Authoritative Server Counters:** Aggregates (`requirements.deliveredQty`, `requirements.committedQty`, `inventoryBatches.reservedQty`, `inventoryBatches.availableQty`) live on the authoritative document and are mutated **exclusively** inside Admin SDK `runTransaction` blocks alongside immutable ledger documents (`inventoryMovements`, `deliveryEvents`, `distributionEvents`, `auditLogs`).

### 9.2 Entity-Relationship Diagram (Mermaid)

```mermaid
erDiagram
    USERS ||--o{ ORGANIZATION_MEMBERS : "belongs to"
    ORGANIZATIONS ||--o{ ORGANIZATION_MEMBERS : "has staff"
    USERS ||--o{ ORGANIZATION_APPLICATIONS : "submits"
    ORGANIZATIONS ||--o| ORGANIZATION_APPLICATIONS : "created from"
    USERS ||--o{ INCIDENT_MEMBERSHIPS : "assigned to"
    INCIDENTS ||--o{ INCIDENT_MEMBERSHIPS : "governed by"
    INCIDENTS ||--o{ RELIEF_ZONES : "contains"
    INCIDENTS ||--o{ RELIEF_CENTERS : "operates"
    ORGANIZATIONS ||--o{ RELIEF_CENTERS : "manages"
    INCIDENTS ||--o{ REQUIREMENTS : "tracks demand"
    RELIEF_ZONES ||--o{ REQUIREMENTS : "scoped to"
    RESOURCE_CATALOG ||--o{ REQUIREMENTS : "defines unit"
    ORGANIZATIONS ||--o{ WAREHOUSES : "owns"
    WAREHOUSES ||--o{ INVENTORY_BATCHES : "stores"
    RESOURCE_CATALOG ||--o{ INVENTORY_BATCHES : "categorizes"
    INVENTORY_BATCHES ||--o{ INVENTORY_MOVEMENTS : "audited by"
    ORGANIZATIONS ||--o{ PLEDGES : "offers"
    INCIDENTS ||--o{ PLEDGES : "targets"
    REQUIREMENTS ||--o{ ALLOCATIONS : "fulfilled by"
    ALLOCATIONS ||--o{ RESERVATIONS : "locks stock/demand"
    INVENTORY_BATCHES ||--o{ RESERVATIONS : "reserved from"
    PLEDGES ||--o{ RESERVATIONS : "committed from"
    ALLOCATIONS ||--o{ CONSIGNMENTS : "dispatched as"
    CONSIGNMENTS ||--o{ DELIVERY_EVENTS : "acknowledged via"
    CONSIGNMENTS ||--o{ DISTRIBUTION_EVENTS : "distributed via"
    USERS ||--o| VOLUNTEER_PROFILES : "has"
    INCIDENTS ||--o{ TASKS : "needs"
    TASKS ||--o{ TASK_ASSIGNMENTS : "matched to"
    VOLUNTEER_PROFILES ||--o{ TASK_ASSIGNMENTS : "executes"
    INCIDENTS ||--o{ ASSISTANCE_REQUESTS : "receives"
    ASSISTANCE_REQUESTS ||--o{ DUPLICATE_REVIEWS : "flagged in"
    USERS ||--o{ NOTIFICATIONS : "receives"
```

### 9.3 Authoritative Collection Specifications (28 Collections)

> Every collection includes `createdAt: Timestamp`, `updatedAt: Timestamp`, and `schemaVersion: number` unless explicitly append-only. All timestamps are server-generated (`FieldValue.serverTimestamp()`).

#### 1. `users`
- **Purpose:** Authenticated user profile, language preference, and cached platform role metadata.
- **Fields:** `uid` (string, PK, req), `displayName` (string, req), `email` (string, opt), `phone` (string, opt), `preferredLang` (`'en'|'hi'`, req), `platformRole` (`'citizen'|'volunteer'|'supplier'|'org_user'|'platform_admin'`, req, server-only write), `status` (`'active'|'suspended'`, req), `primaryOrgId` (string, opt), `createdAt`, `updatedAt`.
- **Readers:** Self (`uid == auth.uid`), `platform_admin` (metadata only, no private contact if unneeded).
- **Writers:** Self (only `displayName`, `preferredLang`, `phone` on active account; **never** `platformRole` or `status`); Server Admin SDK for role/status.
- **Indexes:** `(platformRole, status)`.
- **Retention:** Retained while account active; anonymized within 30 days of user deletion request except audit IDs.
- **Example:** `{"uid":"usr_91a","displayName":"Ananya Verma","preferredLang":"hi","platformRole":"org_user","status":"active"}`

#### 2. `organizations`
- **Purpose:** Verified or suspended humanitarian NGOs, municipal agencies, and institutional suppliers.
- **Fields:** `orgId` (string, PK, req), `name` (string, req), `orgType` (`'ngo'|'ddma_govt'|'municipal'|'supplier'`, req), `registrationNumber` (string, req), `verificationStatus` (`'pending_verification'|'verified'|'suspended'|'revoked'`, req), `verifiedByUid` (string, opt), `verifiedAt` (Timestamp, opt), `operatingDistricts` (string[], req), `contactEmail` (string, req), `contactPhone` (string, req), `enrolledIncidentIds` (string[], req), `createdAt`, `updatedAt`.
- **Readers:** Public reads limited projection via API/public summary (`verified` org names/districts only); full doc readable by org members, assigned incident coordinators, `platform_admin`.
- **Writers:** Server Admin SDK only (created on application submission or verification).
- **Indexes:** `(verificationStatus, orgType)`, `(operatingDistricts array-contains, verificationStatus)`.
- **Retention:** 7 years post-closure for humanitarian accountability.
- **Example:** `{"orgId":"org_seva01","name":"Jan Seva Relief Trust","orgType":"ngo","registrationNumber":"MH-NGO-2019-4412","verificationStatus":"verified","operatingDistricts":["Pune","Raigad"],"enrolledIncidentIds":["inc_2026_pune_flood"]}`

#### 3. `organizationApplications`
- **Purpose:** Onboarding requests submitted by prospective NGOs/suppliers awaiting `platform_admin` review.
- **Fields:** `appId` (PK, req), `applicantUid` (req), `orgName` (req), `orgType` (req), `registrationNumber` (req), `supportingDocPaths` (string[], opt), `operatingDistricts` (string[], req), `status` (`'submitted'|'under_review'|'approved'|'rejected'`, req), `reviewedByUid` (opt), `reviewNotes` (opt), `createdOrgId` (opt), `createdAt`, `updatedAt`.
- **Readers:** `applicantUid`, `platform_admin`.
- **Writers:** Server API (`POST /api/v1/organizations/apply`, `POST /api/v1/admin/organizations/:id/verify`).
- **State Transitions:** `submitted` → `under_review` → `approved` | `rejected`.
- **Indexes:** `(status, createdAt desc)`.
- **Retention:** 3 years.
- **Example:** `{"appId":"app_102","applicantUid":"usr_44b","orgName":"Sahyadri Aid Network","orgType":"ngo","status":"under_review","operatingDistricts":["Satara"]}`

#### 4. `organizationMembers`
- **Purpose:** Composite membership binding users to organizations (`docId = {orgId}_{uid}`). Enables 1-`get()` security rules.
- **Fields:** `memberId` (`{orgId}_{uid}`, PK, req), `orgId` (req), `uid` (req), `role` (`'org_admin'|'org_staff'|'warehouse_manager'|'dispatcher'`, req), `status` (`'active'|'invited'|'revoked'`, req), `invitedByUid` (req), `createdAt`, `updatedAt`.
- **Readers:** Self (`uid == auth.uid`), active `org_admin` of same `orgId`, `platform_admin`.
- **Writers:** Server API only (prevents self-promotion).
- **Indexes:** `(uid, status)`, `(orgId, role, status)`.
- **Retention:** 5 years after revocation (audit trail).
- **Example:** `{"memberId":"org_seva01_usr_91a","orgId":"org_seva01","uid":"usr_91a","role":"org_admin","status":"active"}`

#### 5. `incidents`
- **Purpose:** Authoritative disaster/emergency record governing lifecycle, visibility, and cross-incident isolation.
- **Fields:** `incidentId` (PK, req), `title` (string, req), `titleHi` (string, opt), `incidentType` (`'flood'|'earthquake'|'storm'|'heatwave'|'landslide'|'other'`, req), `status` (`'draft'|'under_verification'|'approved'|'active'|'recovery'|'closed'|'archived'`, req), `publicVisible` (boolean, req), `officialReference` (string, req — e.g., DDMA order ID), `district` (string, req), `state` (string, req), `boundaryGeoJson` (GeoJSON Polygon/MultiPolygon string or structured object, req), `bbox` (`[minLng, minLat, maxLng, maxLat]`, req), `leadOrgId` (string, req), `operationalStart` (Timestamp, req), `operationalEnd` (Timestamp, opt), `verifiedByUid` (string, opt), `lastVerifiedAt` (Timestamp, opt), `dataFreshnessAt` (Timestamp, req), `isSimulation` (boolean, req, must be `false` in prod), `createdAt`, `updatedAt`.
- **Readers:** Public if `publicVisible == true && status in ['active','recovery']`; otherwise assigned `incidentMemberships` or `platform_admin` (metadata).
- **Writers:** Server API (`incident_coordinator` / `platform_admin`).
- **State Transitions:** `draft` → `under_verification` → `approved` → `active` → `recovery` → `closed` → `archived`.
- **Indexes:** `(publicVisible, status, operationalStart desc)`, `(district, status)`.
- **Retention:** Permanent archive (read-only once `archived`).
- **Example:** `{"incidentId":"inc_2026_raigad_flood","title":"Raigad Monsoon Flood Response","incidentType":"flood","status":"active","publicVisible":true,"officialReference":"DDMA/RGD/2026/089","district":"Raigad","state":"Maharashtra","isSimulation":false}`

#### 6. `incidentMemberships`
- **Purpose:** Composite authorization mapping (`docId = {incidentId}_{uid}`) separating global admins from incident-specific coordinators and responders.
- **Fields:** `membershipId` (`{incidentId}_{uid}`, PK, req), `incidentId` (req), `uid` (req), `orgId` (opt), `role` (`'incident_coordinator'|'verifier'|'logistics_observer'|'responder'`, req), `status` (`'active'|'revoked'`, req), `assignedByUid` (req), `justification` (string, req), `createdAt`, `updatedAt`.
- **Readers:** Self, active `incident_coordinator` of `incidentId`, `platform_admin`.
- **Writers:** Server API (`platform_admin` assigns coordinators; coordinator assigns org responders).
- **Indexes:** `(uid, status)`, `(incidentId, role, status)`.
- **Retention:** 7 years.
- **Example:** `{"membershipId":"inc_2026_raigad_flood_usr_c1","incidentId":"inc_2026_raigad_flood","uid":"usr_c1","role":"incident_coordinator","status":"active","justification":"Assigned DDMA nodal officer"}`

#### 7. `reliefZones`
- **Purpose:** Operational sub-areas (wards, gram panchayats, blocks) inside an incident with accessibility & remoteness metadata.
- **Fields:** `zoneId` (PK, req), `incidentId` (req), `name` (req), `nameHi` (opt), `polygonGeoJson` (req), `centroid` (`{lat, lng}`, req), `geohash` (req), `estimatedAffectedPop` (number, opt), `accessibilityStatus` (`'accessible'|'restricted'|'cut_off'|'unassessed'`, req), `roadClosures` (`Array<{id, description, verifiedAt, verifiedByUid}>`, opt), `remotenessScore` (number `0..1`, req — prevents remote neglect), `lastAssessedAt` (Timestamp, opt), `visibilityTier` (`'public'|'incident_restricted'`, req), `createdAt`, `updatedAt`.
- **Readers:** Public if `visibilityTier == 'public'` and parent incident is public; else incident members.
- **Writers:** Server API (`incident_coordinator`).
- **Indexes:** `(incidentId, accessibilityStatus)`, `(incidentId, geohash)`.
- **Retention:** Tied to incident archival.
- **Example:** `{"zoneId":"zone_mahad_04","incidentId":"inc_2026_raigad_flood","name":"Mahad Ward 4 (Riverbank)","accessibilityStatus":"restricted","remotenessScore":0.78,"visibilityTier":"public"}`

#### 8. `reliefCenters`
- **Purpose:** Officially approved public or restricted relief shelters/camps with timestamped capacity.
- **Fields:** `centerId` (PK, req), `incidentId` (req), `zoneId` (req), `orgId` (req), `name` (req), `visibilityTier` (`'public'|'org_restricted'|'incident_restricted'|'sensitive'`, req), `location` (`{lat, lng, geohash, addressText}`, req), `operationalStatus` (`'preparing'|'open'|'at_capacity'|'temporarily_closed'|'closed'`, req), `verifiedCapacity` (number, req), `reportedOccupancy` (number, opt), `capacityVerifiedAt` (Timestamp, req), `accessibilityFeatures` (string[], opt — wheelchair, medical_bay, women_safe_space), `contactChannel` (string, req), `operationalHours` (string, req), `admissionProcedure` (string, req), `publicVisible` (boolean, req), `createdAt`, `updatedAt`.
- **Readers:** Public only when `publicVisible == true && visibilityTier == 'public'`; `sensitive` centers restricted strictly to owning org + assigned `incident_coordinator`.
- **Writers:** Server API (owning `org_admin` or `incident_coordinator`; `publicVisible` requires coordinator approval).
- **Indexes:** `(incidentId, publicVisible, operationalStatus)`, `(incidentId, zoneId)`.
- **Retention:** 7 years.
- **Example:** `{"centerId":"ctr_mahad_school","incidentId":"inc_2026_raigad_flood","zoneId":"zone_mahad_04","orgId":"org_seva01","name":"Zilla Parishad High School Relief Camp","visibilityTier":"public","operationalStatus":"open","verifiedCapacity":250,"reportedOccupancy":165,"publicVisible":true}`

#### 9. `resourceCatalog`
- **Purpose:** Canonical taxonomy of 11 humanitarian resource categories and normalized base units preventing unit mixing.
- **Fields:** `resourceId` (PK, req), `category` (`'drinking_water'|'packaged_food'|'hygiene'|'clothing'|'blankets'|'shelter_materials'|'sanitation'|'medical_supplies'|'transport_capacity'|'logistical_equipment'|'other_approved'`, req), `name` (req), `nameHi` (req), `baseUnit` (req — e.g. `liter`, `packet`, `kit`, `piece`, `kg`, `vehicle_trip`), `allowedUnits` (`Array<{unit, multiplierToBase}>`, req), `isPerishable` (boolean, req), `requiresMedicalAuth` (boolean, req), `isDiscrete` (boolean, req), `active` (boolean, req).
- **Readers:** All authenticated + public catalog summary.
- **Writers:** `platform_admin` via Server API.
- **Indexes:** `(category, active)`.
- **Retention:** Permanent (versioned; never hard-deleted if referenced).
- **Example:** `{"resourceId":"res_water_1l","category":"drinking_water","name":"Potable Drinking Water","nameHi":"पीने का स्वच्छ पानी","baseUnit":"liter","allowedUnits":[{"unit":"liter","multiplierToBase":1},{"unit":"bottle_1l","multiplierToBase":1},{"unit":"jerrycan_20l","multiplierToBase":20}],"isPerishable":true,"requiresMedicalAuth":false,"isDiscrete":false,"active":true}`

#### 10. `requirements`
- **Purpose:** Authoritative verified demand per `(incidentId, zoneId, resourceId, periodKey)`.
- **Fields:** `requirementId` (PK, req), `incidentId` (req), `zoneId` (req), `resourceId` (req), `category` (req), `baseUnit` (req), `periodKey` (string, req — e.g. `2026-W32-D1` or ISO date range), `periodStart` (Timestamp, req), `periodEnd` (Timestamp, req), `requestedQty` (number `>=0`, req), `verifiedQty` (number `>=0`, req — $R$), `deliveredQty` (number `>=0`, req — $D$), `committedQty` (number `>=0`, req — $C$), `unallocatedQty` (number `>=0`, req — $U = \max(0, R-D-C)$), `priorityLevel` (`1|2|3|4|5`, req — coordinator-assigned), `verificationStatus` (`'pending'|'verified'|'revised'|'closed'`, req), `verificationSource` (string, req), `verifiedByUid` (opt), `version` (number, req — optimistic concurrency), `lastUpdatedAt` (Timestamp, req).
- **Validation:** `unallocatedQty === Math.max(0, verifiedQty - deliveredQty - committedQty)`; `requiresMedicalAuth` resources require a verified medical coordinator/officer tag.
- **Readers:** Incident members + verified NGOs enrolled in `incidentId` + aggregated zone summary public.
- **Writers:** Server API **only** (`incident_coordinator` verifies $R$ & priority; atomic reservation/delivery transactions update $C, D, U, version$).
- **Indexes:** `(incidentId, verificationStatus, priorityLevel desc)`, `(incidentId, zoneId, periodKey)`.
- **Retention:** 7 years.
- **Example:** `{"requirementId":"req_mahad_food_d1","incidentId":"inc_2026_raigad_flood","zoneId":"zone_mahad_04","resourceId":"res_food_pkt","baseUnit":"packet","periodKey":"2026-08-05","requestedQty":600,"verifiedQty":500,"deliveredQty":0,"committedQty":0,"unallocatedQty":500,"priorityLevel":5,"verificationStatus":"verified","version":1}`

#### 11. `warehouses`
- **Purpose:** Authorized supply storage depots owned by verified NGOs or DDMAs.
- **Fields:** `warehouseId` (PK, req), `orgId` (req), `name` (req), `district` (req), `location` (`{lat, lng, geohash, addressText}`, req), `visibilityTier` (`'org_restricted'|'incident_restricted'|'sensitive'`, req), `status` (`'active'|'full'|'inactive'`, req), `coldChainCapable` (boolean, req), `enrolledIncidentIds` (string[], req), `createdAt`, `updatedAt`.
- **Readers:** Owning org members; `incident_coordinator` for `enrolledIncidentIds`; **never** public.
- **Writers:** Server API (`org_admin` / `warehouse_manager`).
- **Indexes:** `(orgId, status)`, `(enrolledIncidentIds array-contains, status)`.
- **Retention:** 7 years.
- **Example:** `{"warehouseId":"wh_pune_01","orgId":"org_seva01","name":"Pune Central Staging Depot","district":"Pune","visibilityTier":"incident_restricted","status":"active","coldChainCapable":false}`

#### 12. `inventoryBatches`
- **Purpose:** Lot-level physical stock in a warehouse enabling FEFO expiry control and atomic reservations.
- **Fields:** `batchId` (PK, req), `warehouseId` (req), `orgId` (req), `resourceId` (req), `baseUnit` (req), `lotCode` (string, req), `onHandQty` (number `>=0`, req), `reservedQty` (number `>=0`, req), `availableQty` (number `>=0`, req — `onHandQty - reservedQty`), `incomingQty` (number `>=0`, req), `dispatchedQty` (number `>=0`, req), `damagedQty` (number `>=0`, req), `expiredQty` (number `>=0`, req), `condition` (`'new'|'good'|'usable_minor_wear'|'damaged'|'expired'`, req), `expiryDate` (Timestamp, opt), `medicalAuthorized` (boolean, req), `version` (number, req), `createdAt`, `updatedAt`.
- **Validation:** `availableQty === onHandQty - reservedQty >= 0`; expired batches (`expiryDate <= now`) cannot have `availableQty` allocated.
- **Readers:** Owning org members; `incident_coordinator` for incidents enrolled by `orgId`.
- **Writers:** Server API **only** via transactional movement/reservation endpoints.
- **Indexes:** `(warehouseId, resourceId, expiryDate asc)`, `(orgId, resourceId, availableQty desc)`.
- **Retention:** 7 years.
- **Example:** `{"batchId":"bat_food_88","warehouseId":"wh_pune_01","orgId":"org_seva01","resourceId":"res_food_pkt","baseUnit":"packet","lotCode":"LOT-2026-A","onHandQty":300,"reservedQty":0,"availableQty":300,"condition":"new","version":1}`

#### 13. `inventoryMovements`
- **Purpose:** Immutable append-only inventory ledger preventing untracked stock edits.
- **Fields:** `movementId` (PK, req), `batchId` (req), `warehouseId` (req), `orgId` (req), `movementType` (`'intake'|'reserve'|'release_reservation'|'dispatch'|'accept_delivery'|'damage'|'expire'|'adjustment'|'return'`, req), `deltaOnHand` (number, req), `deltaReserved` (number, req), `deltaDispatched` (number, req), `referenceType` (`'pledge'|'reservation'|'consignment'|'manual_audit'`, req), `referenceId` (req), `reason` (string, req), `actorUid` (req), `createdAt` (Timestamp, req).
- **Readers:** Owning org members; incident coordinator (for referenced consignments/allocations); `platform_admin` (audit).
- **Writers:** Server Admin SDK **only** inside inventory/reservation transactions. Never updated or deleted.
- **Indexes:** `(batchId, createdAt desc)`, `(orgId, createdAt desc)`.
- **Retention:** 7 years (immutable).
- **Example:** `{"movementId":"mov_001","batchId":"bat_food_88","movementType":"reserve","deltaOnHand":0,"deltaReserved":300,"referenceType":"reservation","referenceId":"rsv_901","reason":"Approved allocation alc_501"}`

#### 14. `pledges`
- **Purpose:** Supplier/NGO resource offers prior to verified warehouse intake or approved commitment. **Never reduces $U$ directly.**
- **Fields:** `pledgeId` (PK, req), `supplierUid` (req), `supplierOrgId` (opt), `incidentId` (req), `resourceId` (req), `offeredQty` (number `>0`, req), `committedQty` (number `>=0`, req), `fulfilledQty` (number `>=0`, req), `originalUnit` (req), `normalizedQty` (number `>0`, req), `baseUnit` (req), `condition` (`'new'|'good'|'refurbished'`, req), `expiryDate` (Timestamp, opt), `availableFrom` (Timestamp, req), `availableUntil` (Timestamp, req), `logisticsMode` (`'supplier_delivery'|'pickup_required'`, req), `pickupLocation` (opt), `restrictions` (string, opt), `status` (`'submitted'|'under_review'|'approved'|'partially_committed'|'fully_committed'|'withdrawn'|'expired'|'fulfilled'`, req), `verifiedPhysically` (boolean, req), `version` (number, req), `createdAt`, `updatedAt`.
- **Readers:** Owning supplier/org, assigned `incident_coordinator`.
- **Writers:** Server API (`supplier` creates/withdraws; `incident_coordinator` reviews/approves).
- **Indexes:** `(incidentId, status, resourceId)`, `(supplierUid, createdAt desc)`.
- **Retention:** 5 years.
- **Example:** `{"pledgeId":"plg_77","supplierUid":"usr_sup1","incidentId":"inc_2026_raigad_flood","resourceId":"res_food_pkt","offeredQty":500,"normalizedQty":500,"baseUnit":"packet","status":"approved","verifiedPhysically":true,"version":2}`

#### 15. `allocations`
- **Purpose:** Coordinator-approved (or proposed) matching between a verified requirement and a supply source (warehouse batch or approved pledge), carrying full explainability metadata.
- **Fields:** `allocationId` (PK, req), `incidentId` (req), `requirementId` (req), `zoneId` (req), `resourceId` (req), `sourceType` (`'inventory_batch'|'pledge'`, req), `sourceId` (req — `batchId` or `pledgeId`), `sourceOrgId` (req), `proposedQty` (number `>0`, req), `approvedQty` (number `>=0`, req), `baseUnit` (req), `status` (`'proposed'|'approved'|'partially_fulfilled'|'fulfilled'|'rejected'|'cancelled'|'expired'`, req), `proposalOrigin` (`'coordinator'|'ngo_offer'|'algorithm_recommendation'`, req), `explanation` (`{reason, scoreBreakdown, constraintsApplied, remainingUnmetAfter, uncertaintyFlags}`, req), `overrideJustification` (string, opt), `proposedByUid` (req), `approvedByUid` (opt), `approvedAt` (Timestamp, opt), `idempotencyKey` (string, req), `createdAt`, `updatedAt`.
- **Readers:** `incident_coordinator`, `sourceOrgId` members, receiving zone orgs.
- **Writers:** Server API **only** (`POST /api/v1/allocations`, `POST /api/v1/allocations/:id/approve`).
- **Indexes:** `(incidentId, status, createdAt desc)`, `(requirementId, status)`.
- **Retention:** 7 years.
- **Example:** `{"allocationId":"alc_501","incidentId":"inc_2026_raigad_flood","requirementId":"req_mahad_food_d1","sourceType":"inventory_batch","sourceId":"bat_food_88","proposedQty":300,"approvedQty":300,"status":"approved","proposalOrigin":"ngo_offer"}`

#### 16. `reservations`
- **Purpose:** Atomic lock linking an `allocationId`, `requirementId`, and `sourceId` with expiration and state transitions.
- **Fields:** `reservationId` (PK, req), `allocationId` (req), `incidentId` (req), `requirementId` (req), `sourceType` (`'inventory_batch'|'pledge'`, req), `sourceId` (req), `reservedQty` (number `>0`, req), `dispatchedQty` (number `>=0`, req), `deliveredQty` (number `>=0`, req), `status` (`'active'|'partially_dispatched'|'completed'|'released'|'expired'`, req), `expiresAt` (Timestamp, req), `version` (number, req), `createdAt`, `updatedAt`.
- **Readers:** `incident_coordinator`, owning org/supplier.
- **Writers:** Server Admin SDK transaction **only**.
- **Indexes:** `(status, expiresAt asc)`, `(requirementId, status)`.
- **Retention:** 7 years.
- **Example:** `{"reservationId":"rsv_901","allocationId":"alc_501","requirementId":"req_mahad_food_d1","reservedQty":300,"dispatchedQty":0,"deliveredQty":0,"status":"active","version":1}`

#### 17. `consignments`
- **Purpose:** Physical shipment tracking with opaque QR token from dispatch approval to receipt and discrepancy resolution.
- **Fields:** `consignmentId` (PK, req), `qrToken` (string, opaque UUIDv4/ULID — **no PII**, req), `incidentId` (req), `allocationId` (req), `reservationId` (req), `sourceOrgId` (req), `destinationType` (`'warehouse'|'relief_center'|'distribution_point'`, req), `destinationId` (req), `destinationZoneId` (req), `resourceId` (req), `baseUnit` (req), `dispatchedQty` (number `>0`, req), `acceptedQty` (number `>=0`, req), `damagedQty` (number `>=0`, req), `distributedQty` (number `>=0`, req), `status` (`'created'|'dispatch_approved'|'in_transit'|'arrived'|'received_accepted'|'received_with_discrepancy'|'rejected'|'returned'|'cancelled'|'closed'`, req), `vehicleInfo` (string, opt), `assignedVolunteerUid` (opt), `dispatchedAt` (Timestamp, opt), `arrivedAt` (Timestamp, opt), `createdAt`, `updatedAt`.
- **Readers:** `sourceOrgId`, receiving org, `incident_coordinator`, assigned volunteer (limited consignment view).
- **Writers:** Server API **only** (`POST /api/v1/consignments/:id/transition`).
- **Indexes:** `(qrToken)` unique, `(incidentId, status)`, `(sourceOrgId, status)`.
- **Retention:** 7 years.
- **Example:** `{"consignmentId":"cns_301","qrToken":"rgc_01JFK8Z9X2M7Q4P1W3N6V8B5","incidentId":"inc_2026_raigad_flood","dispatchedQty":300,"acceptedQty":295,"damagedQty":5,"distributedQty":295,"status":"closed"}`

#### 18. `deliveryEvents`
- **Purpose:** Immutable handover & arrival verification records (warehouse/camp receipt, distinct from community distribution).
- **Fields:** `eventId` (PK, req), `consignmentId` (req), `incidentId` (req), `eventType` (`'dispatch_verified'|'handover'|'arrival_acknowledged'|'receipt_verified'|'discrepancy_reported'|'rejected'|'returned'`, req), `acceptedQty` (number, req), `damagedQty` (number, req), `shortageQty` (number, req), `notes` (string, opt), `scanMethod` (`'qr_camera'|'manual_code'`, req), `actorUid` (req), `createdAt` (Timestamp, req).
- **Readers:** Source org, receiving org, `incident_coordinator`.
- **Writers:** Server API **only** (append-only).
- **Indexes:** `(consignmentId, createdAt asc)`.
- **Retention:** 7 years.
- **Example:** `{"eventId":"dev_11","consignmentId":"cns_301","eventType":"receipt_verified","acceptedQty":295,"damagedQty":5,"shortageQty":0,"scanMethod":"qr_camera"}`

#### 19. `distributionEvents`
- **Purpose:** Last-mile proof of distribution to affected communities (prevents counting warehouse intake as community aid).
- **Fields:** `distributionId` (PK, req), `consignmentId` (req), `incidentId` (req), `zoneId` (req), `centerId` (opt), `orgId` (req), `resourceId` (req), `distributedQty` (number `>0`, req), `baseUnit` (req), `beneficiaryHouseholdsCount` (number, opt — aggregate count only, no survivor names), `distributionLocationTier` (`'relief_center'|'distribution_point'`, req), `recordedByUid` (req), `verifiedByCoordinatorUid` (opt), `createdAt` (Timestamp, req).
- **Readers:** Owning org, `incident_coordinator` (aggregate metrics public).
- **Writers:** Server API **only** (validates `sum(distributedQty) <= consignment.acceptedQty`).
- **Indexes:** `(incidentId, zoneId, createdAt desc)`, `(consignmentId)`.
- **Retention:** 7 years.
- **Example:** `{"distributionId":"dst_21","consignmentId":"cns_301","zoneId":"zone_mahad_04","distributedQty":295,"baseUnit":"packet","beneficiaryHouseholdsCount":140}`

#### 20. `volunteerProfiles`
- **Purpose:** Volunteer capabilities, languages, availability, and verified qualification badges.
- **Fields:** `uid` (PK, req), `ageBracket` (`'18_plus'|'under_18'`, req), `skills` (string[], req), `verifiedQualifications` (`Array<{code, verifiedByOrgId, verifiedAt, expiresAt}>`, req), `languages` (`Array<'en'|'hi'|'mr'|'ta'|'bn'|'te'|string>`, req), `availabilitySlots` (`Array<{dayOfWeek, startHour, endHour}>`, req), `preferredDistricts` (string[], req), `affiliatedOrgId` (opt), `activeAssignmentsCount` (number, req), `maxConcurrentTasks` (number, req, default 2), `safetyPolicyAcceptedAt` (Timestamp, req), `createdAt`, `updatedAt`.
- **Readers:** Self, `affiliatedOrgId` admin, `incident_coordinator` (for enrolled incident).
- **Writers:** Self (skills, languages, availability, districts); Server API (`verifiedQualifications`, `activeAssignmentsCount`).
- **Indexes:** `(preferredDistricts array-contains, ageBracket)`.
- **Retention:** 2 years inactive, or anonymized on deletion.
- **Example:** `{"uid":"usr_vol7","ageBracket":"18_plus","skills":["warehouse_coordination","inventory_counting","translation"],"languages":["en","hi","mr"],"activeAssignmentsCount":1,"maxConcurrentTasks":2}`

#### 21. `tasks`
- **Purpose:** Operational volunteer tasks scoped to an incident/zone/warehouse.
- **Fields:** `taskId` (PK, req), `incidentId` (req), `zoneId` (opt), `orgId` (req), `title` (req), `category` (`'admin'|'warehouse'|'inventory'|'translation'|'food_packaging'|'data_entry'|'distribution_assist'|'specialized_medical'|'specialized_rescue'`, req), `isHazardousOrSpecialized` (boolean, req), `requiredQualifications` (string[], req), `requiredLanguages` (string[], opt), `minAge18` (boolean, req), `slotsNeeded` (number, req), `slotsFilled` (number, req), `shiftStart` (Timestamp, req), `shiftEnd` (Timestamp, req), `status` (`'open'|'assigned'|'in_progress'|'completed'|'cancelled'`, req), `createdAt`, `updatedAt`.
- **Readers:** Incident members + verified volunteers matching district/org (hazardous tasks hidden or gated).
- **Writers:** Server API (`org_admin` or `incident_coordinator`; hazardous tasks require coordinator approval).
- **Indexes:** `(incidentId, status, shiftStart asc)`.
- **Retention:** 5 years.
- **Example:** `{"taskId":"tsk_12","incidentId":"inc_2026_raigad_flood","orgId":"org_seva01","title":"Warehouse Packet Counting","category":"inventory","isHazardousOrSpecialized":false,"minAge18":true,"slotsNeeded":4,"slotsFilled":1,"status":"open"}`

#### 22. `taskAssignments`
- **Purpose:** Individual volunteer assignment lifecycle (`docId = {taskId}_{uid}` prevents duplicate assignment).
- **Fields:** `assignmentId` (`{taskId}_{uid}`, PK, req), `taskId` (req), `incidentId` (req), `uid` (req), `status` (`'proposed'|'accepted'|'declined'|'active'|'completed'|'cancelled'`, req), `safetyAcknowledged` (boolean, req), `approvedByUid` (opt — mandatory if hazardous), `hoursLogged` (number, opt), `completionNotes` (opt), `createdAt`, `updatedAt`.
- **Readers:** Self (`uid`), task owning org, `incident_coordinator`.
- **Writers:** Server API **only** (enforces qualification, age, shift conflict, and workload cap checks).
- **Indexes:** `(uid, status)`, `(incidentId, status)`.
- **Retention:** 5 years.
- **Example:** `{"assignmentId":"tsk_12_usr_vol7","taskId":"tsk_12","uid":"usr_vol7","status":"accepted","safetyAcknowledged":true}`

#### 23. `assistanceRequests`
- **Purpose:** Citizen-submitted requests for assistance (unverified until reviewed; never auto-counted as $R$).
- **Fields:** `requestId` (PK, req), `trackingTokenHash` (string, req — SHA-256 of opaque tracking token), `reporterUid` (opt), `incidentId` (req), `zoneId` (opt), `localityText` (string, req), `approxGeo` (`{lat, lng, geohash}`, opt — coarsened for public views), `locationSource` (`'gps'|'manual'`, req), `category` (req), `resourceId` (opt), `requestedQty` (number, opt), `description` (string, req), `contactChannel` (string, opt), `consentGiven` (boolean, req), `photoPaths` (string[], opt), `status` (`'submitted'|'under_review'|'verified_linked'|'potential_duplicate'|'merged'|'rejected'|'fulfilled_proxy'|'withdrawn'`, req), `linkedRequirementId` (opt), `duplicateGroupId` (opt), `clientOperationId` (string, req — idempotency), `createdAt`, `updatedAt`.
- **Readers:** Reporter (`reporterUid == auth.uid` or hashed tracking token via API), assigned `incident_coordinator`, explicitly authorized org verifiers (contact PII masked unless dispatched). **Never** public or `platform_admin` without incident role.
- **Writers:** Server API (`POST /api/v1/requests`, `PATCH /api/v1/requests/:id`).
- **Indexes:** `(incidentId, status, createdAt desc)`, `(incidentId, category, approxGeo.geohash)`.
- **Retention:** PII purged/anonymized 90 days after incident closure.
- **Example:** `{"requestId":"reqst_882","incidentId":"inc_2026_raigad_flood","localityText":"Near Mahad Bus Stand","locationSource":"manual","category":"drinking_water","requestedQty":20,"consentGiven":true,"status":"under_review"}`

#### 24. `duplicateReviews`
- **Purpose:** Human-review queue for potential duplicate citizen assistance requests.
- **Fields:** `reviewId` (PK, req), `incidentId` (req), `primaryRequestId` (req), `candidateRequestId` (req), `similarityScore` (number `0..1`, req), `matchSignals` (string[], req — e.g. `['same_geohash_6','same_category','within_6h']`), `decision` (`'pending'|'confirmed_duplicate'|'distinct_households'|'appealed'`, req), `decidedByUid` (opt), `decisionReason` (opt), `createdAt`, `updatedAt`.
- **Readers:** Assigned `incident_coordinator` / verifiers.
- **Writers:** Server API **only**. Never auto-deletes requests.
- **Indexes:** `(incidentId, decision, similarityScore desc)`.
- **Retention:** 1 year post-incident.
- **Example:** `{"reviewId":"dup_41","incidentId":"inc_2026_raigad_flood","primaryRequestId":"reqst_880","candidateRequestId":"reqst_882","similarityScore":0.84,"matchSignals":["same_geohash_6","same_category"],"decision":"pending"}`

#### 25. `notifications`
- **Purpose:** Scoped user/organization operational notifications.
- **Fields:** `notificationId` (PK, req), `recipientUid` (req), `incidentId` (opt), `type` (req), `title` (req), `body` (req), `actionUrl` (opt), `read` (boolean, req), `createdAt` (Timestamp, req).
- **Readers:** `recipientUid == auth.uid`.
- **Writers:** Server API creates; recipient may update `read: true` only.
- **Indexes:** `(recipientUid, read, createdAt desc)`.
- **Retention:** 90 days.
- **Example:** `{"notificationId":"ntf_19","recipientUid":"usr_91a","type":"allocation_approved","title":"Allocation #alc_501 Approved","read":false}`

#### 26. `operationalSettings`
- **Purpose:** Authoritative feature activation controls and emergency kill switches (`docId = 'global'`).
- **Fields:** `settingsId` (`'global'`, PK, req), `publicIncidentInfo` (boolean, req), `citizenRequests` (boolean, req), `orgOnboarding` (boolean, req), `volunteerRegistration` (boolean, req), `liveCommitments` (boolean, req), `allocationApprovals` (boolean, req), `dispatchManagement` (boolean, req), `distributionRecording` (boolean, req), `optionalAiEnabled` (boolean, req), `emergencySuspension` (boolean, req), `suspensionBanner` (string, opt), `updatedByUid` (req), `updatedAt` (Timestamp, req).
- **Readers:** All clients (public read of active feature flags so UI shows honest disabled banners).
- **Writers:** Server API (`platform_admin` **only**).
- **Indexes:** None needed (singleton doc).
- **Retention:** Current state + history in `auditLogs`.
- **Example:** `{"settingsId":"global","publicIncidentInfo":true,"citizenRequests":false,"liveCommitments":false,"optionalAiEnabled":false,"emergencySuspension":false}`

#### 27. `idempotencyKeys`
- **Purpose:** Server-side atomic deduplication store for state-changing API requests (`docId = sha256(actorKey + ':' + idempotencyKey)`).
- **Fields:** `keyHash` (PK, req), `endpoint` (req), `status` (`'in_progress'|'completed'`, req), `responseCode` (number, opt), `responseBody` (map, opt), `expiresAt` (Timestamp, req — 24h TTL), `createdAt`.
- **Readers/Writers:** Server Admin SDK **only** (`allow read, write: if false;` in client Firestore rules).
- **Retention:** 24–72 hours (TTL policy).

#### 28. `auditLogs`
- **Purpose:** Tamper-evident, append-only security and humanitarian operations audit trail.
- **Fields:** `auditId` (PK, req), `actorUid` (req), `actorRole` (req), `action` (req — e.g. `allocation.approved`, `role.granted`, `override.applied`), `targetCollection` (req), `targetId` (req), `incidentId` (opt), `orgId` (opt), `reason` (opt), `beforeSummary` (map, opt — PII redacted), `afterSummary` (map, opt — PII redacted), `requestId` (req), `createdAt` (Timestamp, req).
- **Readers:** `platform_admin` (all metadata); `incident_coordinator` (scoped to `incidentId`); `org_admin` (scoped to `orgId`).
- **Writers:** Server Admin SDK **only** (`allow write: if false;` in client Firestore rules).
- **Indexes:** `(incidentId, createdAt desc)`, `(orgId, createdAt desc)`, `(actorUid, createdAt desc)`.
- **Retention:** 7 years (immutable).

---

## 10. Security Architecture & Access Control

### 10.1 Default-Deny Policy & Rule Complexity Budgeting

Firestore Security Rules enforce strict **execution limits**:
- Maximum **10 `get()` / `exists()` / `getAfter()` calls** per single-document read or query evaluation.
- Maximum **20 `get()` / `exists()` / `getAfter()` calls** per batched write or client transaction.

To guarantee rules never fail due to budget exhaustion or deeply nested conditions:
1. **All authoritative writes execute server-side** via Vercel Serverless Functions + Firebase Admin SDK inside transactions. Client Firestore rules set `allow write: if false;` on `organizations`, `organizationMembers`, `incidents`, `incidentMemberships`, `requirements`, `inventoryBatches`, `inventoryMovements`, `allocations`, `reservations`, `consignments`, `deliveryEvents`, `distributionEvents`, `operationalSettings`, `idempotencyKeys`, and `auditLogs`.
2. **Client reads use deterministic O(1) lookups:** Checking org membership requires 1 `get()`, checking incident membership requires 1 `get()`, and checking platform admin uses Firebase Auth Custom Claim `request.auth.token.platformRole == 'platform_admin'` (0 `get()` calls!). Maximum `get()` calls per rule = **2**.

### 10.2 Representative Firestore Rules Pattern (`firestore.rules`)

```javascript
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    function isSignedIn() {
      return request.auth != null && request.auth.token.suspended != true;
    }
    function isPlatformAdmin() {
      return isSignedIn() && request.auth.token.platformRole == 'platform_admin';
    }
    function hasOrgRole(orgId) {
      return isSignedIn() &&
        exists(/databases/$(database)/documents/organizationMembers/$(orgId + '_' + request.auth.uid)) &&
        get(/databases/$(database)/documents/organizationMembers/$(orgId + '_' + request.auth.uid)).data.status == 'active';
    }
    function hasIncidentRole(incidentId, roles) {
      return isSignedIn() &&
        exists(/databases/$(database)/documents/incidentMemberships/$(incidentId + '_' + request.auth.uid)) &&
        get(/databases/$(database)/documents/incidentMemberships/$(incidentId + '_' + request.auth.uid)).data.status == 'active' &&
        get(/databases/$(database)/documents/incidentMemberships/$(incidentId + '_' + request.auth.uid)).data.role in roles;
    }

    // Default deny
    match /{document=**} {
      allow read, write: if false;
    }

    match /operationalSettings/global {
      allow read: if true;
      allow write: if false; // Server-only
    }

    match /incidents/{incidentId} {
      allow read: if (resource.data.publicVisible == true && resource.data.status in ['active', 'recovery'])
                  || hasIncidentRole(incidentId, ['incident_coordinator', 'verifier', 'logistics_observer', 'responder'])
                  || isPlatformAdmin();
      allow write: if false;
    }

    match /assistanceRequests/{requestId} {
      allow read: if (isSignedIn() && resource.data.reporterUid == request.auth.uid)
                  || hasIncidentRole(resource.data.incidentId, ['incident_coordinator', 'verifier']);
      // Platform admin intentionally excluded unless explicitly assigned to incidentMemberships
      allow write: if false;
    }

    match /inventoryBatches/{batchId} {
      allow read: if hasOrgRole(resource.data.orgId);
      allow write: if false;
    }
  }
}
```
*(Note: In P1, `hasOrgRole` and `hasIncidentRole` should store the `get(...)` result in a `let` binding when Firestore rules version supports or use helper `memberData()` pattern carefully—note Firestore Rules CEL does not have `let` variables in expressions, so `exists(...) && get(...).data.status == ...` counts as 1–2 evaluations; caching by Firestore evaluator deduplicates identical `get(path)` calls within the same evaluation, keeping total unique calls $\le 2$.)*

### 10.3 Firebase Storage Security Rules (`storage.rules`)

- **Private by default:** Zero public `allow read: if true;` buckets.
- **Path taxonomy:**
  - `incidents/{incidentId}/requests/{requestId}/{fileName}`: Readable only by uploader (`uid`) or active `incident_coordinator`/`verifier` via `firestore.exists(/databases/(default)/documents/incidentMemberships/$(incidentId + '_' + request.auth.uid))`. Writes capped at $\le 2\text{ MB}$, `image/(jpeg|png|webp)` only, preferably via server-issued signed upload or authenticated upload gated by `operationalSettings/global`.
  - `organizations/{orgId}/verification/{fileName}`: Readable only by `org_admin` of `orgId` or `platform_admin` claim.

### 10.4 Security Controls Matrix (`SEC-*`)

| ID | Control | Implementation Mechanism |
| :--- | :--- | :--- |
| `SEC-001` | No Self-Escalation | Custom claims & `platformRole` / `organizationMembers` / `incidentMemberships` writable only via Admin SDK after caller role verification. |
| `SEC-002` | Cross-Org Isolation | All org queries filtered by `orgId`; Firestore rules & API middleware assert active `organizationMembers/{orgId}_{uid}`. |
| `SEC-003` | Cross-Incident Isolation | Every operational doc carries `incidentId`; coordinators & citizens scoped strictly to matching `incidentId`. |
| `SEC-004` | Platform Admin PII Shield | `platform_admin` has zero rule access to `assistanceRequests`, `duplicateReviews`, or `sensitive` relief centers without an audited `incidentMemberships` record. |
| `SEC-005` | Rate Limiting & Abuse Guard | Serverless API enforces sliding-window IP + UID rate limits (e.g., 5 citizen requests/15 min/IP, 60 operational API calls/min/UID) using Firestore/Upstash or in-memory + Firestore token bucket. |
| `SEC-006` | Secure Error Handling | API errors return standardized `{ code, message, requestId }` without stack traces, Firestore paths, or internal SQL/SDK dumps. |
| `SEC-007` | Input Validation & Sanitization | Strict Zod schemas reject unknown keys (`.strict()`), enforce numeric bounds, validate GeoJSON coordinates, and strip HTML/script tags. |
| `SEC-008` | Audit Completeness | Every privilege grant/revocation, allocation approval, coordinator override, consignment transition, and flag toggle writes an immutable `auditLogs` doc inside the same transaction. |

### 10.5 Positive & Negative Authorization Test Matrix (Required in P1)

Every sensitive collection must pass automated Firebase Emulator security-rule & API tests:
1. **Unauthenticated read on `assistanceRequests`, `inventoryBatches`, `warehouses`, `auditLogs`, `sensitive` `reliefCenters`:** MUST FAIL (`PERMISSION_DENIED`).
2. **Authenticated `citizen` reading another citizen's `assistanceRequests`:** MUST FAIL.
3. **`platform_admin` without `incidentMemberships` reading `assistanceRequests`:** MUST FAIL.
4. **Verified NGO A (`org_seva01`) reading NGO B (`org_asha02`) `inventoryBatches`:** MUST FAIL.
5. **Coordinator of Incident A writing/approving requirement in Incident B:** MUST FAIL.
6. **Client attempting direct Firestore `.update({ verificationStatus: 'verified' })` on `organizations` or `.update({ availableQty: 999 })` on `inventoryBatches`:** MUST FAIL.
7. **Volunteer attempting self-assignment to `isHazardousOrSpecialized: true` task:** MUST FAIL (`403 Forbidden`).
8. **Active `incident_coordinator` reading `requirements` & `assistanceRequests` in their assigned `incidentId`:** MUST PASS.

---

## 11. Privacy & Humanitarian Data Protection

### 11.1 Threat & Privacy Assessment

| Asset / Data Class | Primary Threat | Mitigation & Safeguard |
| :--- | :--- | :--- |
| **Survivor Identities & Exact Locations** | Stalking, exploitation, targeted harassment, or media exposure of vulnerable households | Collect minimal fields (`localityText`, coarsened `approxGeo`); never expose survivor PII or exact GPS coordinates on public maps, API responses, or URLs; mask contact channels except to assigned delivery responders. |
| **Supporting Request Photographs** | Embedded EXIF GPS coordinates, device fingerprints, or unauthorized public URLs | Strip all EXIF/metadata client-side via `<canvas>` re-encoding before upload; store in private Firebase Storage; serve only via short-lived signed URLs to incident-authorized verifiers. |
| **Sensitive Shelters (e.g. women/child safe spaces)** | Public disclosure enabling unauthorized physical access | `visibilityTier: 'sensitive'` strictly suppresses records from public queries, map exports, and unprivileged staff. |
| **Volunteer Personal Details** | Unsolicited contact or continuous surveillance | No continuous GPS tracking; age verified via boolean/bracket (`18_plus`) rather than exposing DOB publicly; volunteer phone/email visible only to assigned task coordinator/org admin. |
| **Operational Logs & URLs** | PII leakage in Vercel logs, error tracking, or QR codes | Redact phone numbers, emails, names, and tokens from structured logs; QR codes carry strictly opaque `rgc_<ULID>` tokens with zero embedded PII. |

### 11.2 Data Minimization, Retention & Deletion

- **Strictly Prohibited Fields:** Aadhaar numbers, PAN/Voter IDs, biometric templates, caste/religion/political affiliation fields, or personal medical diagnoses.
- **Consent:** Citizen request forms require explicit, plain-language English/Hindi consent acknowledging data usage for relief verification and coordination.
- **Retention & Purge:**
  - `assistanceRequests` contact PII anonymized/purged **90 days** after parent incident enters `closed` or `archived`.
  - Supporting photos deleted from Storage **90 days** post-incident closure (unless flagged under active audit hold).
  - Aggregated non-PII zone demand and distribution totals retained **7 years** for accountability.

### 11.3 Indian Legal & Humanitarian Alignment (Pending Counsel Verification)

- **Digital Personal Data Protection Act, 2023 (DPDPA):**
  - *Section 7(h) & Explanation:* Recognizes processing of personal data without formal consent notice for taking measures to ensure safety of, or provide assistance/services to, any individual during any "disaster" as defined under **Section 2(d) of the Disaster Management Act, 2005**.
  - *Section 8(5):* Security safeguards remain mandatory—data fiduciaries must implement reasonable technical and organizational security safeguards to prevent personal data breaches even during disaster relief.
- **Sphere / ICRC Humanitarian Data Principles:** Do No Harm, purpose limitation, proportionality, and data minimization.
- **Explicit Disclaimer:** *ReliefGrid does not claim formal legal compliance certification solely from architectural design; authoritative legal review by qualified Indian counsel and DDMA/SDMA data-governance officers is an external operational prerequisite prior to live deployment.*

---

## 12. API Architecture & Contracts

### 12.1 Cross-Cutting API Standards

- **Runtime:** Vercel Serverless Functions (`api/v1/...`), Node.js 20 LTS.
- **Authentication:** `Authorization: Bearer <Firebase_ID_Token>` verified via `adminAuth.verifyIdToken(token, true)` (checks revocation).
- **Feature Gate Middleware:** Every operational endpoint checks `operationalSettings/global` (`emergencySuspension == false` and respective feature flag `== true`) before executing business logic, returning `503 SERVICE_DISABLED` if inactive.
- **Idempotency:** All state-changing `POST`/`PATCH` endpoints accept `Idempotency-Key` header (UUIDv4/ULID). Keys are atomically checked/committed in `idempotencyKeys` inside or alongside the transaction.
- **Standard Error Envelope:**
  ```json
  { "error": { "code": "INSUFFICIENT_AVAILABLE_STOCK", "message": "Requested 300 packets exceeds batch availableQty (200).", "requestId": "req_01JFK..." } }
  ```

### 12.2 Authoritative API Endpoint Catalog

| Method & Path | Purpose | Auth & Authz | Validation & Idempotency | Transaction & Audit | Rate Limit |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `GET /api/health` | Honest multi-layer readiness probe | Public (no secrets returned) | None | Live read on `operationalSettings/global`, optional `?probeWrite=1` (protected by `CRON_SECRET`), Storage bucket `.exists()`, `AI_API_KEY` presence | 30 req/min/IP |
| `POST /api/v1/requests` | Submit citizen assistance request + compute duplicate candidates | Optional Auth (citizen or public if `citizenRequests` flag enabled) | Zod `.strict()`, `clientOperationId` idempotency, coords/locality check | Tx: create `assistanceRequests` + hash tracking token + insert `duplicateReviews` if score $\ge 0.65$ | 5 req/15min/IP |
| `GET /api/v1/requests/track` | Track citizen request status | Tracking token query param + requestId, or Auth `reporterUid` | Token SHA-256 match | Read-only masked projection (no internal notes) | 20 req/min/IP |
| `PATCH /api/v1/requests/:id` | Citizen updates/withdraws own pending request | Auth `reporterUid` or valid tracking token | `status in ['submitted','under_review']` | Tx: update doc + `auditLogs` | 10 req/min/UID |
| `POST /api/v1/organizations/apply` | Submit NGO/Supplier onboarding | Auth user (`orgOnboarding` enabled) | Zod + registration number format | Tx: create `organizationApplications` + `organizations` (`pending_verification`) + `organizationMembers` (`org_admin`) + `auditLogs` | 3 req/hour/UID |
| `POST /api/v1/admin/organizations/:orgId/verify` | Verify, reject, or suspend organization | `platform_admin` | Status transition check + reason | Tx: update `organizations` & application + `auditLogs` + notify applicant | 30 req/min/UID |
| `POST /api/v1/admin/roles` | Provision/revocate `platform_admin` or `incident_coordinator` | `platform_admin` | Target UID exists + justification | Tx: update `incidentMemberships` / `users` + `adminAuth.setCustomUserClaims` + `auditLogs` | 20 req/min/UID |
| `POST /api/v1/incidents` | Create draft incident & GeoJSON boundary | `platform_admin` or authorized `incident_coordinator` | Valid GeoJSON Polygon + officialReference | Tx: create `incidents` (`draft`) + `incidentMemberships` + `auditLogs` | 10 req/min/UID |
| `POST /api/v1/incidents/:id/transition` | Advance incident lifecycle (`draft`→`under_verification`→`approved`→`active`→`recovery`→`closed`→`archived`) | Assigned `incident_coordinator` (`approved`/`active` requires `platform_admin` or DDMA-verified coordinator) | Strict FSM guard + non-empty `officialReference` | Tx: update `incidents.status` + `auditLogs` | 15 req/min/UID |
| `POST /api/v1/requirements/verify` | Create or verify/revise humanitarian demand ($R$, priority) | Assigned `incident_coordinator` (`requiresMedicalAuth` requires medical verifier flag) | `resourceCatalog` unit match, $R \ge D + C$ | Tx: upsert `requirements` + recompute $U = \max(0, R-D-C)$ + `auditLogs` | 60 req/min/UID |
| `POST /api/v1/inventory/intake` | Record verified warehouse stock intake | Active `org_admin`/`warehouse_manager` of `orgId` | Positive qty, normalized unit, expiry $\ge$ now | Tx: create/increment `inventoryBatches` + append `inventoryMovements` (`intake`) + `auditLogs` | 60 req/min/UID |
| `POST /api/v1/inventory/adjust` | Record damaged, expired, or audited stock adjustment | `org_admin`/`warehouse_manager` (large variance flagged to coordinator) | `availableQty` cannot go $<0$; mandatory reason | Tx: update `inventoryBatches` + append `inventoryMovements` + `auditLogs` | 30 req/min/UID |
| `POST /api/v1/pledges` | Submit physical supply pledge | Authenticated `supplier` or verified `org_admin` (`liveCommitments` enabled) | Positive qty, unit in `resourceCatalog`, no payment fields | Tx: create `pledges` (`submitted`) + `auditLogs` | 20 req/min/UID |
| `POST /api/v1/pledges/:id/review` | Approve/reject/verify physical availability of pledge | Assigned `incident_coordinator` | Valid transition + `verifiedPhysically` flag | Tx: update `pledges` + `auditLogs` | 30 req/min/UID |
| `POST /api/v1/allocations/recommend` | Run deterministic allocation recommendation engine | Assigned `incident_coordinator` or enrolled `org_admin` | Read-only solver over incident $U$ and available batches/pledges | **Does not mutate DB**; returns proposals + explanations + infeasibility report | 20 req/min/UID |
| `POST /api/v1/allocations` | Propose an allocation (from NGO offer, coordinator, or recommendation) | Verified enrolled `org_admin` or `incident_coordinator` | `Idempotency-Key`, unit match, `proposedQty > 0` | Tx: create `allocations` (`proposed`) + `auditLogs` | 30 req/min/UID |
| `POST /api/v1/allocations/:id/approve` | Approve allocation & execute atomic reservation | Assigned `incident_coordinator` (`allocationApprovals` enabled) | `Idempotency-Key`, optimistic `version`, optional `overrideJustification` | **Atomic Tx:** lock `requirements`, `inventoryBatches`/`pledges`, cap `reserveQty = min(requested, U, available)`, create `reservations`, update `allocations`, append `inventoryMovements`, write `auditLogs` | 60 req/min/UID |
| `POST /api/v1/consignments` | Create consignment & opaque QR token from approved reservation | Source `org_admin`/`dispatcher` (`dispatchManagement` enabled) | `qty <= reservation.reservedQty - dispatchedQty` | Tx: create `consignments` (`created`) + update `reservations.dispatchedQty` + `auditLogs` | 40 req/min/UID |
| `POST /api/v1/consignments/:id/transition` | Advance consignment (approve dispatch, dispatch, arrival, verify receipt, discrepancy, reject, return) | Scoped by step: source org (dispatch), assigned volunteer/driver (in_transit/arrived), receiving org/coordinator (receipt/discrepancy) | `Idempotency-Key`, QR token match if scanned, `accepted + damaged + shortage == dispatched` | **Atomic Tx:** update `consignments`, `inventoryBatches` (release/deduct/intake if warehouse-to-warehouse), `requirements` ($C$ & $D$), append `deliveryEvents` & `inventoryMovements`, write `auditLogs` | 60 req/min/UID |
| `POST /api/v1/distributions` | Record last-mile distribution to affected community | Receiving `org_admin`/`org_staff` or coordinator (`distributionRecording` enabled) | `sum(distributedQty) <= consignment.acceptedQty` | Tx: create `distributionEvents`, update `consignments.distributedQty`, update `requirements.deliveredQty` (if last-mile model) & `auditLogs` | 60 req/min/UID |
| `POST /api/v1/volunteers/tasks/:id/assign` | Propose, accept, or coordinator-approve volunteer task assignment | Volunteer (non-hazardous accept) or `org_admin`/`incident_coordinator` | Age `18+` check, qualification match, no shift overlap, `activeAssignmentsCount < maxConcurrentTasks`, hazardous blocked for self-assign | Tx: create/update `taskAssignments` + update `tasks.slotsFilled` + `volunteerProfiles.activeAssignmentsCount` + `auditLogs` | 30 req/min/UID |
| `POST /api/v1/duplicates/:id/resolve` | Mark flagged request pair as `confirmed_duplicate` or `distinct_households` | Assigned `incident_coordinator` / `verifier` | Mandatory `decisionReason`; never deletes doc | Tx: update `duplicateReviews` + `assistanceRequests.status` + `auditLogs` | 40 req/min/UID |
| `POST /api/v1/admin/settings` | Toggle operational activation flags or emergency suspension | `platform_admin` | Mandatory `reason`; validates flag schema | Tx: update `operationalSettings/global` + `auditLogs` | 10 req/min/UID |
| `POST /api/v1/interop/export` | Export CSV, JSON, GeoJSON, or UN OCHA 3W/4W report | Enrolled `org_admin`, `incident_coordinator`, or `platform_admin` (metadata) | Redacts PII based on caller role | Read-only export + `auditLogs` entry | 10 req/min/UID |
| `POST /api/v1/ai/assist` | Optional AI duplicate/translation/summary helper | Authenticated coordinator/verifier (`optionalAiEnabled == true` & key present) | Strips PII before prompt; marks output `untrusted: true` | Returns advisory payload; **never writes authoritative DB** | 15 req/min/UID |

### 12.3 `/api/health` Honest Readiness Specification

`/api/health` returns `200 OK` (when app is up, even if external dependencies are degraded, OR `503` only on explicit `?strict=1` readiness probe failure) with distinct, non-conflated status fields:
```json
{
  "app": { "status": "ok", "version": "1.0.0", "simulationMode": false },
  "config": {
    "firebaseClientConfigured": true,
    "firebaseAdminConfigured": true,
    "aiKeyConfigured": false
  },
  "liveVerification": {
    "authAdminReady": true,
    "firestoreConnected": true,
    "firestorePersistenceVerified": false,
    "storageBucketProvisioned": "unverified_or_disabled"
  },
  "operationalFlags": {
    "publicIncidentInfo": true,
    "citizenRequests": false,
    "liveCommitments": false,
    "emergencySuspension": false
  },
  "checkedAt": "2026-12-05T03:52:10.000Z"
}
```
- **Rule:** Presence of `FIREBASE_ADMIN_PRIVATE_KEY` sets `firebaseAdminConfigured: true`, **never** `firestoreConnected: true`. `firestoreConnected` requires an actual live `.get()` against `operationalSettings/global` within a 3s timeout. `firestorePersistenceVerified` is `true` only when a protected write-read-delete canary passes.

---

## 13. Operational Lifecycle State Machines

### 13.1 Incident Lifecycle

```mermaid
stateDiagram-v2
    [*] --> draft
    draft --> under_verification : Submit official reference
    under_verification --> approved : DDMA/Platform Admin verifies
    under_verification --> draft : Returned for correction
    approved --> active : Coordinator activates response
    active --> recovery : Acute phase ends
    recovery --> closed : All active consignments & distributions reconciled
    closed --> archived : 90-day PII purge completed
```

### 13.2 Supply Pledge Lifecycle

```mermaid
stateDiagram-v2
    [*] --> submitted
    submitted --> under_review : Coordinator opens review
    under_review --> approved : Verified terms (not yet stock)
    under_review --> withdrawn : Supplier withdraws
    approved --> partially_committed : Reservation < normalizedQty
    approved --> fully_committed : Reservation == normalizedQty
    partially_committed --> fully_committed : Remaining qty reserved
    partially_committed --> fulfilled : Committed qty delivered
    fully_committed --> fulfilled : All consignments accepted
    approved --> expired : availableUntil passed
    approved --> withdrawn : Supplier withdraws uncommitted qty
```

### 13.3 15-Step Resource Movement & Consignment Lifecycle

1. **Verified Requirement ($R$):** Coordinator verifies zone need in `requirements`.
2. **Resource Identified:** Available `inventoryBatches` (FEFO) or `approved` `pledges` discovered.
3. **Allocation Proposed:** NGO/Coordinator/Solver creates `allocations` (`proposed`).
4. **Coordinator Approval:** Coordinator calls `POST /api/v1/allocations/:id/approve`.
5. **Atomic Inventory Reservation:** Transaction creates `reservations` (`active`), increments `requirements.committedQty` ($C$), increments `inventoryBatches.reservedQty`, decrements `availableQty`, appends `inventoryMovements`.
6. **Consignment Created:** Source org generates `consignments` (`created`) with opaque `qrToken`.
7. **Dispatch Approved:** Warehouse manager/dispatcher transitions to `dispatch_approved`.
8. **Consignment Dispatched:** Physical departure verified (`in_transit`); `inventoryBatches.onHandQty` & `reservedQty` decrement, `dispatchedQty` increments.
9. **Arrival Acknowledged:** Receiving team scans QR or enters code (`arrived`).
10. **Quantity & Condition Verified:** Receiver inspects counts (`acceptedQty`, `damagedQty`, `shortageQty`).
11. **Accepted Resources Recorded:** `deliveryEvents` (`receipt_verified`) written; consignment transitions to `received_accepted` or `received_with_discrepancy` (or `rejected` → `returned`).
12. **Community Distribution Recorded:** Last-mile team logs `distributionEvents` (`distributedQty <= acceptedQty`) to affected households/camp.
13. **Discrepancies Resolved:** Coordinator resolves damaged/shortage variance (reallocation or write-off movement).
14. **Inventory & Demand Reconciled:** `requirements.committedQty` ($C$) decreases by fulfilled reservation; `requirements.deliveredQty` ($D$) increases strictly upon verified delivery/distribution per destination rule (warehouse transfers move stock into destination `inventoryBatches` **without** incrementing $D$; only relief-centre/distribution-point acceptance & community `distributionEvents` increment $D$).
15. **Operational Audit Trail Completed:** Consignment transitions to `closed`; immutable `auditLogs` chain complete.

### 13.4 Relief Centre Operational Status & Visibility

- **Status:** `preparing` → `open` ↔ `at_capacity` ↔ `temporarily_closed` → `closed`.
- **Capacity Freshness:** Every capacity/occupancy display renders `capacityVerifiedAt` relative age and flags figures older than **6 hours** as `Stale — Unconfirmed Real-Time Occupancy`.

---

## 14. Mathematical Allocation Models & Algorithm Pseudocode

### 14.1 Core Unmet-Demand Accounting Invariant (`ALG-001`)

For every incident $i$, relief zone $z$, resource $r$, and distribution period $t$:

$$U_{i,z,r,t} = \max\left(0,\; R_{i,z,r,t} - D_{i,z,r,t} - C_{i,z,r,t}\right)$$

Where:
- $R_{i,z,r,t} \ge 0$: Coordinator-verified requirement in canonical `baseUnit`.
- $D_{i,z,r,t} \ge 0$: Quantity actually accepted at last-mile distribution points / relief centres (excluding warehouse-to-warehouse staging transfers and excluding damaged/rejected units).
- $C_{i,z,r,t} \ge 0$: Sum of `active` + `partially_dispatched` reservation quantities **not yet delivered**.
- **Double-Count Prevention Invariant:** Whenever a consignment delivers $q_{\text{acc}}$ accepted units (plus $q_{\text{lost}}$ damaged/shortage released), the transaction atomically executes:
  - $C \leftarrow C - (q_{\text{acc}} + q_{\text{short\_released}})$
  - $D \leftarrow D + q_{\text{acc}}$ (only if last-mile destination)
  - $U \leftarrow \max(0, R - D - C)$
- **Pledge Isolation Invariant:** Unapproved or uncommitted `pledges` have $0$ effect on $C$, $D$, or $U$.

### 14.2 Unit Normalization (`ALG-002`)

Before any comparison or optimization, inputs $(q, u)$ are mapped through `resourceCatalog[r].allowedUnits`:
$$q_{\text{base}} = q \times \text{multiplierToBase}(r, u)$$
If `resourceId` mismatch or `u` is absent from `allowedUnits`, reject immediately (`400 INCOMPATIBLE_UNIT`). If `isDiscrete == true`, enforce integer floor/rounding rules during allocation.

### 14.3 Deterministic Baseline Allocation Algorithm (`ALG-003`)

**Design Goal:** Fast ($<50\text{ ms}$), completely deterministic (tie-broken by `requirementId` / `batchId` lexicographical order), zero native solver dependency, FEFO-compliant, fairness-aware, and fully explainable.

**Composite Urgency & Equity Score** for requirement $k = (z, r, t)$ with $U_k > 0$:

$$W_k = \underbrace{\alpha \cdot \frac{P_k}{5}}_{\text{Coordinator Priority}} + \underbrace{\beta \cdot \text{deadlineUrgency}(t_{\text{end}})}_{\text{Deadline Proximity}} + \underbrace{\gamma \cdot \text{remoteness}(z)}_{\text{Anti-Neglect Equity}} + \underbrace{\delta \cdot \left(1 - \frac{D_k + C_k}{\max(1, R_k)}\right)}_{\text{Unmet Proportion Fairness}}$$

Recommended default weights (configurable by coordinator per incident, normalized $\alpha+\beta+\gamma+\delta = 1$): $\alpha = 0.40,\; \beta = 0.25,\; \gamma = 0.20,\; \delta = 0.15$.

**Accessibility & Safety Gates (Hard Constraints):**
1. **Expiry Gate:** Batch $b$ eligible iff `b.expiryDate == null` or `b.expiryDate >= t_end + minShelfBufferDays`.
2. **Medical Auth Gate:** If `resource.requiresMedicalAuth == true`, batch $b$ must have `b.medicalAuthorized == true`.
3. **Accessibility Gate:** If `zone.accessibilityStatus == 'cut_off'` and no verified air/boat transport capacity is attached, do **not** propose standard road dispatch; emit an **Infeasibility / Access Blocked Warning** instead.
4. **Equitable Minimum Floor (Anti-Starvation):** Round 1 allocates up to $\min(U_k,\; \lceil \theta \cdot U_k \rceil)$ (e.g., $\theta = 0.50$) across priority-equity sorted zones so one high-volume urban zone cannot monopolize 100% of stock while smaller remote zones get $0$. Round 2 allocates remaining available stock greedily by $W_k$.

#### Baseline Algorithm Pseudocode

```text
ALGORITHM ProposeBaselineAllocations(incidentId, requirements[], batches[], pledges[], zonesMap, transportCapMap):
  INPUT:
    requirements: verified requirements with U_k > 0
    batches: active warehouse batches with availableQty > 0
    pledges: approved, physically verified pledges with uncommittedQty > 0
    zonesMap: zone metadata (remotenessScore, accessibilityStatus, centroid)
  OUTPUT:
    { proposals: AllocationProposal[], infeasibilityReports: InfeasibilityReport[], uncertaintyFlags: string[] }

  1. Build supplyPool:
     - Convert batches and verified pledges into SupplyLot objects in canonical baseUnit.
     - Filter out expired/damaged lots and unverified pledges.
     - Sort lots per resourceId by:
       (a) sourceType == 'inventory_batch' before 'pledge' (physical stock prioritized)
       (b) expiryDate ASC NULLS LAST (FEFO)
       (c) distance(lot.location, zone.centroid) ASC
       (d) lot.id ASC (determinism)

  2. Filter & score activeRequirements:
     - Check zone.accessibilityStatus:
       IF status == 'unassessed': append uncertaintyFlag("Zone " + z + " unassessed; demand may be underreported")
       IF status == 'cut_off' AND transportCapMap[z].verifiedAlternative == false:
         append InfeasibilityReport(reqId, reason="ACCESS_CUT_OFF_NO_VERIFIED_ROUTE", unmet=U_k)
         continue
     - Compute W_k for each feasible requirement.
     - Sort activeRequirements by W_k DESC, requirementId ASC.

  3. Two-Pass Equitable Allocation (Pass 1: Fair Floor theta=0.50; Pass 2: Remainder):
     FOR pass IN [1, 2]:
       FOR req IN activeRequirements:
         IF req.remainingU <= 0: continue
         targetQty = (pass == 1) ? floor_if_discrete(0.5 * req.remainingU) : req.remainingU
         IF targetQty <= 0: continue

         candidateLots = supplyPool[req.resourceId]
           .filter(lot => lot.remainingQty > 0)
           .filter(lot => lot.expiryDate == null OR lot.expiryDate >= req.periodEnd + buffer)
           .filter(lot => !req.requiresMedicalAuth OR lot.medicalAuthorized)
           .sortByFEFOAndDistance(req.zoneCentroid)

         FOR lot IN candidateLots:
           IF targetQty <= 0: break
           assignQty = min(targetQty, lot.remainingQty, transportCapMap.remainingFor(lot.warehouseId, req.zoneId))
           IF req.isDiscrete: assignQty = floor(assignQty)
           IF assignQty <= 0: continue

           lot.remainingQty -= assignQty
           req.remainingU -= assignQty
           targetQty -= assignQty
           proposals.push({
             requirementId: req.id,
             sourceId: lot.id,
             proposedQty: assignQty,
             explanation: BuildExplanation(req, lot, W_k, pass)
           })

  4. Post-Solve Gap & Infeasibility Reporting:
     FOR req IN activeRequirements:
       IF req.remainingU > 0:
         append InfeasibilityReport(req.id, reason="INSUFFICIENT_COMPATIBLE_SUPPLY_OR_TRANSPORT", shortfall=req.remainingU)

  RETURN { proposals, infeasibilityReports, uncertaintyFlags }
```

- **Computational Complexity:** Let $K$ be active requirements and $M$ be candidate supply lots per resource. Sorting takes $O(K \log K + M \log M)$. Two-pass matching visits each lot at most a constant number of times when exhausted, giving **$O(K \log K + M \log M + K \cdot \bar{m})$** time (typically $< 20\text{ ms}$ for $K=500, M=2000$) and **$O(K + M)$** space.

### 14.4 Advanced Optimization Evaluation: Min-Cost Flow & MILP (`ALG-004`)

When multiple warehouses, multi-stop transport limits, and discrete pallet/kit constraints exist, ReliefGrid defines a formal **Multi-Objective Mixed-Integer Linear Program (MILP)** / **Minimum-Cost Network Flow (MCF)** model (executable server-side via WASM/JS LP solver such as `highs` if enabled, with automatic deterministic fallback to `ALG-003` on timeout $>2\text{s}$):

- **Decision Variables:**
  - $x_{b,k} \ge 0$ (integer if `isDiscrete`): quantity shipped from supply lot $b \in B_r$ to requirement $k \in K_r$.
  - $s_k \ge 0$: unmet shortfall slack variable for requirement $k$.
- **Objective Function (Minimize total penalized shortfall + logistics cost + expiry waste, subject to fairness):**

$$\min \sum_{k \in K} W_k \cdot \Phi(s_k) + \lambda_1 \sum_{b,k} \text{cost}(b, k)\, x_{b,k} + \lambda_2 \sum_{b,k} \text{expiryPenalty}(b)\, x_{b,k}$$

Where $\Phi(s_k)$ is a piecewise-linear convex penalty on fractional unmet demand $\frac{s_k}{R_k}$ (penalizing leaving a zone at 0% fulfilled far more heavily than leaving two zones at 20% unfulfilled—preventing remote neglect).
- **Constraints:**
  1. Demand balance: $\sum_{b \in B_r} x_{b,k} + s_k = U_k \quad \forall k$
  2. Supply capacity: $\sum_{k \in K_r} x_{b,k} \le \text{avail}_b \quad \forall b$
  3. Transport capacity per depot/corridor: $\sum_{b \in w,\; k \in z} \text{weight}_r \cdot x_{b,k} \le \text{Cap}_{w,z}$
  4. Compatibility & Safety: $x_{b,k} = 0$ if unit mismatch, expired before $t_{\text{end}}$, unauthorized medical supply, or unverified `cut_off` route.
- **Comparison:** Min-Cost Flow handles fractional supplies in polynomial time $O(V E \log V)$ when discrete rounding isn't strict; MILP enforces exact integer kit counts and fixed vehicle-dispatch costs at higher worst-case complexity (bounded by a 2-second time limit).

### 14.5 Explainability & Human-Override Contract

Every proposed allocation must persist an `explanation` object:
- `reason`: Plain-English/Hindi summary (e.g., *"Selected Batch LOT-2026-A (FEFO: expires 2026-08-20, 18 km away) for Mahad Ward 4 (Priority 5, Remoteness 0.78)."*)
- `scoreBreakdown`: `{ priority, deadline, remoteness, unmetRatio, totalScore }`
- `constraintsApplied`: `["FEFO_EXPIRY_OK", "TRANSPORT_CAP_OK", "EQUITY_FLOOR_50PCT"]`
- `remainingUnmetAfter`: Exact $U'$ after proposal.
- `uncertaintyFlags`: e.g. `["WAREHOUSE_STOCK_AGED_8H"]`.
- `requiresCoordinatorApproval`: Always `true`.
- **Coordinator Override:** Coordinators may manually edit quantities or choose another valid batch, provided they enter a non-empty `overrideJustification` logged to `auditLogs`.

### 14.6 Volunteer Matching Algorithm (`ALG-005`)

1. **Hard Eligibility Filter:**
   - `task.minAge18 == true` $\implies$ `profile.ageBracket == '18_plus'`.
   - `task.requiredQualifications` $\subseteq$ active, unexpired `profile.verifiedQualifications`.
   - If `task.isHazardousOrSpecialized == true`: self-assignment **rejected**; requires coordinator/verified-org nomination + explicit safety ack.
   - `profile.activeAssignmentsCount < profile.maxConcurrentTasks`.
   - Zero overlapping shifts `[shiftStart, shiftEnd]` with existing `accepted`/`active` assignments.
2. **Ranking Score:** Weighted match on `(languageOverlap * 0.35) + (skillMatchRatio * 0.35) + (districtMatch * 0.20) + (lowCurrentWorkload * 0.10)`.

### 14.7 Duplicate Assistance Request Detection (`ALG-006`)

1. **Candidate Blocking:** Query recent requests (within $\pm 48\text{ hours}$) in same `incidentId` and `category` sharing a 6-character geohash prefix (~1.2 km $\times$ 0.6 km) or normalized locality token.
2. **Similarity Score ($S \in [0, 1]$):**
   $$S = 0.30 \cdot \text{geoProx} + 0.25 \cdot \text{timeProx} + 0.20 \cdot \text{qtyMatch} + 0.25 \cdot \text{textSim}$$
   (Where `textSim` uses deterministic normalized token Jaccard/trigram similarity by default, optionally augmented by AI semantic score if enabled.)
3. **Threshold & Policy:**
   - $S \ge 0.65$: Create `duplicateReviews` (`decision: 'pending'`) and flag for coordinator review.
   - **Invariant:** Never auto-delete or auto-reject. Coordinators can mark `distinct_households` (e.g., two neighbors both needing water) or `confirmed_duplicate`, and citizens/verifiers may appeal.

---

## 15. Transactional Duplication Prevention & Concurrency Control

### 15.1 Concurrency Architecture

To guarantee zero over-allocation and zero negative inventory under simultaneous approvals:

1. **Idempotency Keys:** Every approval request sends `Idempotency-Key`. Inside `db.runTransaction`, the server reads `idempotencyKeys/{hash}` first; if `status == 'completed'`, it immediately returns the stored response without re-executing mutations.
2. **Single-Transaction Locking:** Firestore transactions provide serializable/optimistic concurrency isolation on every read document. Both `requirements/{reqId}` and `inventoryBatches/{batchId}` (or `pledges/{pledgeId}`) are read **inside** the transaction before any computation.
3. **Optimistic Version Checks:** Every transaction increments `version` on `requirements`, `inventoryBatches`, and `reservations`. If another transaction modified the document concurrently, Firestore automatically aborts and retries the transaction (up to 5 bounded retries with jitter).
4. **Capped Partial Reservation:** Instead of failing completely when partial unmet demand remains, the approval transaction computes:
   $$\text{reservable} = \min(\text{requestedQty},\; U_{\text{current}},\; \text{sourceAvailable}_{\text{current}})$$
   If $\text{reservable} == 0$, return `409 REQUIREMENT_ALREADY_MET_OR_OUT_OF_STOCK`.

### 15.2 Canonical Concurrent Approval Walkthrough (500 Food Packets Example)

- **Initial State:** `req_mahad_food_d1` has $R = 500, D = 0, C = 0 \implies U = 500$ (`version: 1`).
  - Org A (`bat_A`) offers **300** packets (`availableQty: 300`, `version: 1`).
  - Org B (`bat_B`) offers **500** packets (`availableQty: 500`, `version: 1`).
- **T0 (Concurrent Execution):** Coordinator approves Org A (`300`) and Org B (`500`) simultaneously.
- **T1 (Transaction 1 — Org A commits first):**
  - Reads `req` ($U = 500$) and `bat_A` (`availableQty = 300`).
  - `reservable = min(300, 500, 300) = 300`.
  - Updates `req`: $C \leftarrow 300, U \leftarrow 200, \text{version} \leftarrow 2$.
  - Updates `bat_A`: `reservedQty: 300, availableQty: 0, version: 2`.
  - Creates `reservation_A` (`300`) + `inventoryMovement` + `auditLog`. Commits.
- **T2 (Transaction 2 — Org B retries automatically on `req` contention):**
  - Re-reads `req` ($C = 300, U = 200, \text{version: 2}$) and `bat_B` (`availableQty = 500`).
  - `reservable = min(500, 200, 500) = 200` (automatically capped to remaining $U$!).
  - Updates `req`: $C \leftarrow 500, U \leftarrow 0, \text{version} \leftarrow 3$.
  - Updates `bat_B`: `reservedQty: 200, availableQty: 300, version: 2`.
  - Creates `reservation_B` (`200`, noting partial fulfillment of 500 offer) + `auditLog`.
- **Result:** Total reserved = $300 + 200 = 500$ (exact match to $R$). **Org B retains 300 `availableQty`** in `bat_B` for allocation to other relief zones!

### 15.3 Reservation Expiration, Cancellation & Race-Condition Tests

- **TTL Expiration:** Reservations carry `expiresAt` (default 24h if not dispatched). An authorized cleanup endpoint/cron (or lazy expiration check before new allocations) releases expired `active` reservations back to `inventoryBatches.availableQty` and `requirements.U` inside a transaction.
- **Required Concurrency Test Scenarios:**
  1. 10 concurrent approvals of 100 units against a 500-unit requirement (must commit exactly 500 total, 5 succeed / 5 return `409`).
  2. Two concurrent approvals (300 + 500) against 500 requirement (300 + 200 split, remaining 300 free).
  3. Same `Idempotency-Key` replayed 5 times concurrently (executes exactly once).
  4. Simultaneous `dispatch` and `cancel` on the same reservation (exactly one succeeds).

---

## 16. Offline-First & Synchronization Architecture

### 16.1 PWA & Service Worker Caching Boundaries (`OFF-001`)

- **Precached (Workbox `CacheFirst` / `StaleWhileRevalidate`):** App shell (`index.html`), Vite JS/CSS bundles, EN/HI locale JSONs, Devanagari fonts, crisis icons, and vector map style JSON.
- **Runtime Cached (Bounded LRU):** Public active incident summaries and public relief centre projections (max 24h, tagged with `syncedAt`).
- **Explicitly Excluded from Service Worker Cache (`NetworkOnly`):**
  - `/api/v1/admin/*`, `/api/v1/requests/track`, `/api/v1/audit*`, private Firebase Storage signed image URLs, and auth token endpoints.
  - **Security Rule:** On user sign-out, client clears IndexedDB private queues/drafts belonging to that UID and purges any runtime API caches.

### 16.2 IndexedDB Schema & 7-State Sync Queue (`OFF-002`)

IndexedDB database `reliefgrid_offline_v1` stores:
- `drafts`: In-progress form state keyed by `draftId`.
- `outbox`: Ordered queue of pending mutations `{ opId (ULID), idempotencyKey, endpoint, method, payload, attachmentBlobIds[], syncState, retryCount, nextRetryAt, lastError, createdAt }`.
- `mediaBlobs`: Client-compressed (`max 1280px`, WebP/JPEG $\le 400\text{ KB}$, **EXIF stripped via Canvas**) image blobs awaiting upload.
- `cachedPublicData`: Public incident/centre snapshots with `dataFreshnessAt`.

**Mandatory 7 Sync States:**
1. `locally_saved` — Draft saved in IndexedDB; not yet queued for upload.
2. `pending_sync` — Queued in `outbox` waiting for connectivity.
3. `synchronizing` — Active network request in flight.
4. `server_accepted` — Authoritative backend returned `200`/`201`; optimistic badge replaced with confirmed server record.
5. `conflict_detected` — Server returned `409 CONFLICT` (e.g., inventory batch changed or requirement already met).
6. `rejected` — Server returned `400`/`403` (e.g., validation failure or revoked role).
7. `requires_manual_intervention` — Exceeded max retries or conflict requires operator decision (view diff, discard, or resubmit).

**Sync Protocol Rules:**
- **Exponential Backoff:** $2^n \times 1000\text{ ms} + \text{jitter}$ capped at 5 minutes (`retryCount` max 8 before transitioning to `requires_manual_intervention`).
- **Honest UI Rule:** An offline allocation proposal or distribution log **must never** be shown as "Confirmed" or update authoritative dashboard totals until `syncState == 'server_accepted'`.

---

## 17. GIS & Geospatial Architecture

### 17.1 Map Engine & Tile Provider Policy

- **Library:** **MapLibre GL JS** (lazy-loaded route chunk so non-map routes keep minimal JS).
- **Primary Tile Provider:** **OpenFreeMap** (OpenMapTiles schema, zero API key, unlimited views under OSM ODbL).
- **Fallback / Air-Gapped District Option:** **Protomaps `.pmtiles`** district/state extract served from static CDN/object storage via `pmtiles` protocol handler (1M requests/month free non-commercial hosted tier, or self-hosted).
- **Mandatory Attribution:** Always render visible OSM & provider attribution (`OpenFreeMap © OpenMapTiles Data from OpenStreetMap` / `Protomaps © OpenStreetMap`).

### 17.2 Four-Tier Location Sensitivity Model

| Tier | Examples | Public Visibility | Authenticated Access |
| :--- | :--- | :--- | :--- |
| `public` | Active incident polygons, approved public relief centres, verified public road closures | Visible on public map | All |
| `incident_restricted` | Staging warehouses, supply distribution points, zone-level shortage heatmaps | **Hidden** | Enrolled incident NGOs & coordinators |
| `org_restricted` | Private NGO depots not enrolled in public operations | **Hidden** | Owning org members & platform audit |
| `sensitive` | Survivor request exact coordinates, women/child safe shelters | **Strictly Hidden** | Masked/coarsened (~1 km grid) even internally unless explicitly assigned delivery/verification |

### 17.3 Geospatial Performance, Routing & Non-Map Accessibility

- **Clustering & Indexing:** GeoJSON points use MapLibre `cluster: true` (`clusterMaxZoom: 13`, `clusterRadius: 45`) and Firestore `geohash` + `bbox` prefix queries to render 5,000+ markers smoothly.
- **Road Closures & Routing Guardrail:** Never compute or display autonomous "safe routes" from unverified OSM road graphs. Only display **verified operational road closures** (`reliefZones.roadClosures`) entered by coordinators, with explicit notice that route feasibility requires local authority confirmation.
- **Accessible Non-Map Alternative:** Every map view includes a synchronized, keyboard-navigable **Zone & Centre Data Table** (sortable by unmet demand, distance, capacity freshness, and accessibility status) for screen readers and ultra-low-bandwidth users.

---

## 18. Optional AI Integration Architecture

### 18.1 Strict Optionality & Isolation

- ReliefGrid **must operate 100% of core humanitarian workflows** with `AI_API_KEY` unset and `operationalSettings.global.optionalAiEnabled == false`.
- AI runs strictly server-side via `POST /api/v1/ai/assist` behind a provider interface (`NoopAiProvider` when unconfigured).

### 18.2 Permitted vs. Strictly Prohibited AI Uses

| Permitted (Advisory Only, Human Approval Required) | Strictly Prohibited (Hard-Blocked in Architecture) |
| :--- | :--- |
| Suggesting potential duplicate request pairs with confidence score | Declaring or activating disasters |
| Translating draft notices between English and Hindi (flagged for human review) | Determining humanitarian eligibility or life-critical priority |
| Extracting structured JSON fields from unstructured field notes | Confirming rescue safety or road passability |
| Summarizing daily situation reports with source citations | Making medical diagnoses or triage decisions |
| Flagging anomalous inventory drops for coordinator inspection | Inventing stock, authorizing dispatches, or mutating authoritative DB records |

- **Prompt Privacy & Output Trust:** Strip all names, phone numbers, and exact coordinates before sending text to an external LLM, and only transmit if an authorized processing arrangement is active. Treat every LLM response as **untrusted input** validated via strict Zod schemas and tagged with an `uncertaintyScore` and `requiresHumanConfirmation: true` badge.

---

## 19. Analytics, Measurable Outcomes & Interoperability

### 19.1 Authoritative Metric Formulas & Anti-Inflation Rules

| Metric | Exact Formula | Denominator & Anti-Inflation Guardrail |
| :--- | :--- | :--- |
| **Verified Unmet Requirement ($U$)** | $\sum \max(0, R - D - C)$ | Computed strictly from `requirements` with `verificationStatus == 'verified'`. |
| **Fulfillment Percentage** | $\frac{\sum \min(R, D)}{\sum R} \times 100$ (for $R > 0$) | Caps per-requirement $D$ at $R$ so oversupply in Zone A never inflates fulfillment for Zone B; excludes warehouse intake & pledges. |
| **Commitment Coverage %** | $\frac{\sum \min(R, D + C)}{\sum R} \times 100$ | Distinguishes committed-in-transit ($C$) from delivered ($D$). |
| **Warehouse-to-Last-Mile Conversion** | $\frac{\sum \text{distributedQty}}{\sum \text{acceptedAtWarehouseQty}} \times 100$ | Exposes bottlenecks where goods sit in staging depots. |
| **Inventory Utilization %** | $\frac{\sum (\text{reservedQty} + \text{dispatchedQty})}{\sum (\text{onHandQty} + \text{dispatchedQty})} \times 100$ | Excludes `damagedQty` and `expiredQty`. |
| **Waste / Loss Rate %** | $\frac{\sum (\text{damagedQty} + \text{expiredQty})}{\sum \text{totalIntakeQty}} \times 100$ | Tracks spoilage & transit damage separately. |
| **Median Time-to-Fulfillment** | $\text{median}(t_{\text{distribution}} - t_{\text{reqVerified}})$ | Computed only across closed/fulfilled requirements with valid timestamps. |
| **Data Freshness Lag** | $\text{now} - \min(\text{lastVerifiedAt})$ per active zone | Surfaces stale zones explicitly on command header. |

### 19.2 Interoperability Formats & Provenance

- **Exports (`POST /api/v1/interop/export`):**
  - **CSV & JSON:** Requirements, inventory ledger, consignment summaries (PII stripped).
  - **GeoJSON:** Public incident boundaries, relief zones with unmet-demand properties, public relief centres.
  - **UN OCHA 3W / 4W Convention:** Maps ReliefGrid records to standard columns: `Who` (`organization.name`, `orgType`), `What` (`resourceCatalog.category`, `distributedQty`), `Where` (`district`, `reliefZone.name`, `centroid`), `When` (`periodStart`, `periodEnd`, `operationalStatus`).
- **Validated Imports:** CSV/JSON import parser validates against `resourceCatalog` units, runs duplicate checks, attaches `provenance: { sourceSystem, importedByUid, importedAt }`, and stages records in `under_review` rather than auto-activating them.

---

## 20. Operational Activation Controls & Simulation Policy

### 20.1 Nine Independent Operational Feature Controls

Stored in `operationalSettings/global` and enforced **server-side** on every API route and Firestore rule:
1. `publicIncidentInfo` (may be `true` while live ops remain `false`)
2. `citizenRequests`
3. `orgOnboarding`
4. `volunteerRegistration`
5. `liveCommitments` (pledges)
6. `allocationApprovals`
7. `dispatchManagement`
8. `distributionRecording`
9. `optionalAiEnabled`
Plus master kill switch: **`emergencySuspension: boolean`** (immediately halts all mutations except `platform_admin` flag restoration and read-only public emergency contacts).

### 20.2 Isolated Simulation & Synthetic Scenario Policy

- **Strict Isolation:** Simulation runs **only** in the Firebase Emulator Suite or a dedicated non-production Firebase project with `VITE_SIMULATION_MODE=true`. Production API middleware and Firestore rules reject any write with `isSimulation == true`.
- **Mandatory Banner:** When simulation mode is active, a persistent high-visibility amber banner reads: *"SIMULATION ENVIRONMENT — FICTIONAL DATA ONLY — NOT FOR LIVE DISASTER RESPONSE."*
- **Canonical Simulation Seed Scenario (`scripts/seed-simulation.ts`):**
  - **Incident:** Fictional `SIM-2026-KAVERI-FLOOD` (explicitly prefixed `SIM-`).
  - **10 Fictional Relief Zones:** Spanning urban accessible wards (`Z1–Z4`), peri-urban restricted (`Z5–Z7`), and remote river-cut-off hamlets (`Z8–Z10`, remoteness $0.80$–$0.95$).
  - **5 Fictional Participating Organizations:** 3 NGOs, 1 Municipal Depot, 1 Institutional Supplier.
  - **100 Simulated Volunteers:** Diverse skills, `en`/`hi` languages, 5 carrying specialized medical/rescue credentials, 95 general logistics/admin.
  - **4 Warehouses & 6 Resource Categories:** `5,000+` normalized supply units across varying expiry dates (including 2 near-expiry batches to test FEFO).
  - **Injected Edge Cases:** Concurrent 300+500 allocation requests on a 500-unit requirement, 2 partial deliveries with damaged units, 1 inventory discrepancy, and 3 offline sync conflicts.

---

## 21. Crisis Command UI/UX Design System, Performance & Accessibility

### 21.1 Crisis Command Design Tokens (`UX-001`)

| Token Name | Hex Value | Semantic Role | WCAG Contrast Guidance |
| :--- | :--- | :--- | :--- |
| `--cc-midnight` | `#101C28` | Primary command canvas, dark header, primary text on Cloud | > 14:1 against `#F2F5F7` |
| `--cc-slate` | `#25394A` | Elevated panels, restrained glass cards (`rgba(37,57,74,0.88)` + `backdrop-filter: blur(8px)`), secondary surfaces | > 9:1 against `#F2F5F7` |
| `--cc-amber` | `#F4B942` | Pending verification, partial fulfillment, offline/pending sync, caution | Use dark `#101C28` text on Amber fill (never white text on `#F4B942`) |
| `--cc-red` | `#E56860` | Critical shortage, cut-off zone, expired batch, conflict, emergency suspension | Use `#101C28` text on `#E56860` fill or pair with `#FFFFFF` on darkened `#B93830` for $\ge 4.5:1$ |
| `--cc-emerald` | `#32B88A` | Verified requirement met, server-accepted sync, open relief centre | Use `#101C28` text on `#32B88A` fill for $\ge 4.5:1$ |
| `--cc-cloud` | `#F2F5F7` | Light-mode public citizen canvas, primary light typography on Midnight/Slate | Base neutral surface |

### 21.2 Visual Direction, Layout & Anti-Clutter Rules (`UX-002`)

- **Calm, Operationally Focused Hierarchy:** Restrained glassmorphism only on floating map overlays (`blur <= 8px`, subtle `1px solid rgba(242,245,247,0.12)` border). Zero neon glows, zero decorative 3D/Three.js scenes, zero distracting rainbow gradients.
- **Non-Color Status Encoding:** Every status badge and map marker pairs color with a distinct **icon + text label + shape** (e.g., Triangle + `CUT OFF`, CheckCircle + `VERIFIED`, Clock + `PENDING SYNC`).
- **Desktop Layout (Command & NGO Portals):** Persistent top operational status bar (Incident selector, Freshness age, Network/Sync pill, EN/HI toggle, Role badge) + 60–65% interactive MapLibre canvas + collapsible 35–40% contextual side drawer + tabular allocation/inventory workspace with full keyboard navigation (`Tab`, `Arrow` table navigation, `Esc` drawer close).
- **Mobile Layout (Citizen & Field Volunteer/QR):** Bottom-anchored task navigation, minimum `48x48 px` touch targets, single-column stepped forms, sticky network/offline status banner, and one-tap rear-camera QR scanner with manual code fallback.
- **P1 vs. P2 Split:** P1 implements clean semantic Tailwind layouts using these exact tokens and accessible components; P2 elevates spacing, responsive polish, typography rhythm, empty/loading skeleton states, and micro-interactions without altering domain logic or API calls.

### 21.3 Browser-Native Animation & Performance Budgets (`UX-003`)

- **Refresh-Rate Synchronization:** Use GPU-composited CSS transforms/opacity transitions (`transform`, `opacity`) and `requestAnimationFrame` only where needed; **never** hardcode `setInterval(..., 16)` or cap animations at 60 FPS so displays running at **60 Hz, 90 Hz, 120 Hz, 144 Hz, and 165 Hz** animate natively.
- **Honest Verification Rule:** Do not claim guaranteed hardware refresh-rate performance without physical display verification; honor `@media (prefers-reduced-motion: reduce)` by disabling non-essential motion.
- **Performance Targets (Distinguish Lab vs. Real-User RUM):**

| Surface | Lighthouse Perf | Lighthouse A11y | LCP | INP | CLS | Initial JS (Gzipped) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **Public Routes** (`/`, `/incidents/:id`, `/request`) | $\ge 95$ (Mobile) | $\ge 95$ | $\le 1.8\text{s}$ | $\le 100\text{ ms}$ | $\le 0.05$ | $\le 160\text{ KB}$ (MapLibre lazy-loaded) |
| **Command Dashboards** (`/coordinator`, `/ngo`) | $\ge 85$ (Mobile) / $\ge 92$ (Desktop) | $\ge 95$ | $\le 2.5\text{s}$ | $\le 100\text{ ms}$ | $\le 0.05$ | $\le 380\text{ KB}$ (incl. MapLibre chunk) |

### 21.4 Internationalization (`en`/`hi`) & WCAG 2.2 AA Accessibility (`UX-004`)

- **I18n:** `i18next` + `react-i18next` with typed translation keys (`common`, `citizen`, `volunteer`, `ngo`, `supplier`, `coordinator`, `errors`), persisted in `localStorage` + `users.preferredLang`, `Intl.DateTimeFormat` (`en-IN` / `hi-IN`), `Intl.NumberFormat`, ICU pluralization, and `Noto Sans Devanagari` font subset preloaded cleanly.
- **Accessibility:** Target **WCAG 2.2 AA** via semantic landmarks (`<main>`, `<nav>`, `<aside>`), explicit `<label for>` & `aria-describedby` error messages, `aria-live="polite"` sync/toast announcements, modal focus traps, `200%` text-zoom reflow, and synchronized non-map data tables. *Full WCAG 2.2 AA compliance requires manual assistive-technology testing beyond automated Lighthouse/axe checks.*

---

## 22. Repository Architecture & Module Boundaries

### 22.1 Canonical Directory Structure

```text
reliefgrid/
├── api/                          # Vercel Serverless Functions (Node.js 20 LTS)
│   ├── health.ts                 # Honest multi-layer health probe
│   └── v1/
│       ├── _lib/                 # Admin SDK init, auth verify, idempotency, rate limit, audit
│       ├── requests/             # Citizen requests & duplicate checks
│       ├── organizations/        # Onboarding & admin verification
│       ├── incidents/            # Incident & zone management
│       ├── requirements/         # Verification & unmet calculations
│       ├── inventory/            # Intake & audited adjustments
│       ├── pledges/              # Pledge submission & review
│       ├── allocations/          # Recommend, propose, atomic approve
│       ├── consignments/         # Create, QR lookup, transition
│       ├── distributions/        # Last-mile community distribution
│       ├── volunteers/           # Task matching & assignment
│       ├── admin/                # Roles & operationalSettings flags
│       ├── interop/              # CSV/JSON/GeoJSON/3W-4W export & import
│       └── ai/                   # Optional AI adapter (Noop fallback)
├── src/
│   ├── domain/                   # PURE TS (Zero React, zero Firebase SDK imports!)
│   │   ├── schemas/              # Shared Zod models & validation
│   │   ├── allocation/           # Baseline heuristic, MILP builder, explainability
│   │   ├── inventory/            # Unit conversion, FEFO sorting, balance invariants
│   │   ├── fsm/                  # Pure state transition guards
│   │   ├── duplicates/           # Blocking & similarity scoring
│   │   ├── volunteers/           # Matching & eligibility rules
│   │   └── analytics/            # Pure metric formulas
│   ├── offline/                  # IndexedDB store, outbox queue, EXIF-stripper, backoff sync
│   ├── gis/                      # MapLibre wrapper, GeoJSON builders, geohash, clustering
│   ├── services/                 # Firebase Web SDK client + typed API fetch wrapper
│   ├── auth/                     # Auth context, role hooks, route guards
│   ├── i18n/                     # EN & HI translation bundles + Intl formatters
│   ├── components/               # Reusable accessible Crisis Command UI primitives
│   └── portals/                  # 5 portal modules: citizen, volunteer, ngo, supplier, admin
├── firestore.rules               # Default-deny Firestore Security Rules
├── firestore.indexes.json        # Composite index definitions
├── storage.rules                 # Private Firebase Storage rules
├── firebase.json                 # Emulator & rules configuration
├── scripts/
│   ├── bootstrap-admin.ts        # Out-of-band initial platform_admin provisioning
│   └── seed-simulation.ts        # Isolated 10-zone/5-org/100-volunteer sim seed
├── tests/
│   ├── unit/                     # Vitest pure domain & offline queue tests
│   ├── emulator/                 # Firestore rules, storage rules & concurrency race tests
│   ├── integration/              # API contract & transaction tests
│   ├── e2e/                      # Playwright mobile/desktop/offline/i18n/QR tests
│   └── stress/                   # High-contention & 5k+ batch/marker benchmarks
└── .github/workflows/ci.yml      # Typecheck, lint, unit, emulator, Playwright, build
```

### 22.2 Strict Dependency Direction

`portals / components` $\rightarrow$ `services / offline / gis / auth` $\rightarrow$ `domain` $\leftarrow$ `api/v1`

- **`src/domain/` must never import** `react`, `firebase/firestore`, `firebase-admin`, or browser `window`/`IndexedDB` APIs. This ensures all allocation mathematics, inventory accounting, unit conversions, state machines, and duplicate scoring run identically in Node serverless handlers and Vitest unit suites in milliseconds.

---

## 23. Testing & Verification Architecture

| Layer | Framework | Mandatory Coverage Scope | Explicit Pass Condition |
| :--- | :--- | :--- | :--- |
| **Unit (`TEST-001`)** | Vitest | `U = max(0, R-D-C)`, unit normalization, FEFO expiry sorting, baseline equity allocation, MILP/infeasibility outputs, duplicate scoring, volunteer eligibility, QR token format, exponential backoff | 100% pass; $\ge 90\%$ line/branch coverage on `src/domain` |
| **Security Rules (`TEST-002`)** | Vitest + `@firebase/rules-unit-testing` (Emulator) | Positive & negative tests for all 28 collections + Storage paths: self-escalation, cross-org read, cross-incident write, `platform_admin` PII block, direct client write denial | 100% pass; zero relaxed rules |
| **Concurrency & Transactions (`TEST-003`)** | Vitest + Firestore Emulator + Admin SDK | Concurrent 300+500 split on 500 req; 50 parallel 20-unit claims on 500 stock; 5x identical `Idempotency-Key` replay; partial delivery & discrepancy reconciliation; reservation expiration | Exact balance conservation ($\sum \text{reserved} \le R$, zero negative `availableQty`) across 100% of runs |
| **E2E Browser (`TEST-004`)** | Playwright | All 5 portals end-to-end; EN↔HI switch; GPS denial manual fallback; camera permission denial manual QR entry; offline form queue + reconnect sync; mobile `390x844` & desktop `1440x900` | 100% pass against Firebase Emulator + local preview server |
| **Stress (`TEST-005`)** | Node/Vitest + Playwright | 5,000 inventory batches, 10 concurrent incidents, 10,000 GeoJSON markers clustered, 50 concurrent API submissions, interrupted sync recovery | Zero crashes, API p95 $<1.5\text{s}$ locally, map pan/zoom responsive, zero data corruption |
| **Accessibility (`TEST-006`)** | `@axe-core/playwright` + manual check | Critical routes in EN and HI; keyboard-only navigation; focus traps; non-map zone table | 0 critical/serious axe violations; Lighthouse A11y $\ge 95$ |

---

## 24. Deployment Strategy & CI/CD

### 24.1 Canonical Repository & P1 $\rightarrow$ P2 Continuity

- **Single Canonical GitHub Repo & Single Vercel Project:** Created once in P1. Main branch protected (PR required or CI green required; direct force-push disabled).
- **Lockfile Discipline:** Commit `package-lock.json` (or `pnpm-lock.yaml`) deterministically.
- **P2 Import Rule:** Google AI Studio **must import the exact latest P1 commit** from the canonical repository. P2 must **not** fork into a separate repository or replace `api/`, `src/domain/`, `firestore.rules`, or `storage.rules`.

### 24.2 CI/CD Pipeline (`.github/workflows/ci.yml`)

1. `npm ci`
2. `npm run typecheck` (`tsc --noEmit`) & `npm run lint`
3. `npm run test:unit` (Vitest)
4. `firebase emulators:exec` running `npm run test:emulator` (Security rules + Concurrency race suite)
5. `npm run build` (Vite production bundle + bundle-size budget check)
6. `npm run test:e2e` (Playwright against built preview + Emulator)
7. Deploy to Vercel Preview (PR) / Production (`main`), followed by `GET /api/health` verification.

### 24.3 Production Readiness, Rollback & Domain Isolation

- **Rollback Strategy:** Instant Vercel deployment promotion to previous verified immutable deployment + Firebase Rules/Indexes versioned in Git (`firebase deploy --only firestore:rules,firestore:indexes`).
- **Two-Stage Launch Separation:** Public deployment of static/informational views (`publicIncidentInfo: true`, all live operational flags `false`) is explicitly separated from **Operational Activation** (enabled only after live backend canary verification, verified DDMA/NGO onboarding, and legal review).

---

## 25. Originality & Competitive Analysis

> *Comparison grounded in documented architecture of Sahana Eden, Sahana ShaRe Hub, and UN OCHA 3W/4W frameworks; deployment-specific municipal customizations outside public documentation are marked as unverified.*

| Dimension | Sahana Eden | Sahana ShaRe Hub | UN OCHA 3W/4W (ActivityInfo / ReportHub / HDX) | ReliefGrid (Target Differentiation) |
| :--- | :--- | :--- | :--- | :--- |
| **Architecture & Ops Cost** | Python/Web2py + PostgreSQL/MySQL; requires dedicated VM/server hosting | Built on Sahana Eden framework (e.g., Sri Lanka monsoon/landslide deployment) | Reporting spreadsheets, ActivityInfo, KoBoToolbox, HDX aggregation | Serverless Vercel + Firebase; near-zero idle cost suitable for Indian district/NGO budgets |
| **Offline-First Field UX** | Supports server-to-server local instance sync for remote field offices | Web portal workflows oriented toward agency reporting | Primarily periodic reporting templates / mobile data forms | Browser-native PWA + IndexedDB 7-state sync queue for intermittent mobile connectivity on any smartphone |
| **Atomic Duplication Guard** | Request/pledge matching modules; relational DB transactions *(batch-splitting & idempotent client-replay UX vary by deployment)* | 4W tracking + agency "commit" to logged needs to curb overlap | Post-hoc gap/overlap reporting rather than real-time stock locking | **Transactionally locked** reservations ($U = \max(0, R-D-C)$) with concurrent split (e.g., 300+200) & idempotency keys |
| **Last-Mile vs. Warehouse** | Tracks inventory & shelters across modules *(strict distinction depends on org workflow config)* | Tracks 4W presence, pledges, and sitreps | Reports outputs/beneficiaries periodically | Hard architectural split: `pledges` $\neq$ `inventoryBatches` $\neq$ `deliveryEvents` (warehouse) $\neq$ `distributionEvents` (community) |
| **Allocation Transparency** | Manual or rule-based matching *(explainable multi-objective equity weights not standardized across deployments)* | Coordinator/agency commitment matching | Analytical gap maps post-collection | Deterministic FEFO + remoteness equity scoring with per-proposal explanations & infeasibility reports |
| **Humanitarian Privacy** | Granular RBAC; includes Missing Persons / DVI & Hospital modules | Public transparency dashboard + agency logs | Public 3W/4W aggregated to admin levels | Explicit non-surveillance scope (no missing persons/EHR/biometrics/Aadhaar), EXIF stripping, and Admin PII Shield |

**Measurable Improvement Criteria (Testable in Isolated Simulation):** Reduce double-committed allocation waste to **0%**, reduce remote-zone starvation gap vs. naive first-come-first-served greedy assignment, and ensure **0 lost field submissions** across simulated connectivity drops.

---

## 26. Risk Register

| # | Risk | Likelihood | Impact | Prevention | Detection | Recovery | Owner | Acceptance Test |
| :--- | :--- | :---: | :---: | :--- | :--- | :--- | :--- | :--- |
| R1 | **Incorrect Requirement Data** | High | High | Require coordinator verification; reject citizen auto-promotion to $R$ | Audit trail & variance alerts | Coordinator revision (`requirements/verify`) | Incident Coordinator | `TEST-FR-015` |
| R2 | **Stale Inventory** | High | High | Append-only `inventoryMovements`; freshness timestamps | Age warning $>12\text{h}$ in allocation UI | Physical audit `inventory/adjust` | NGO Warehouse Mgr | `TEST-FR-019` |
| R3 | **Duplicate Commitments** | Medium | Critical | Atomic Firestore `runTransaction` + `idempotencyKeys` + $U$ cap | Transaction contention metrics | Release excess/expired reservation | Backend / Coordinator | `TEST-003` |
| R4 | **Network Outages** | High | High | PWA + IndexedDB outbox + compact vector tiles | `navigator.onLine` + API timeout pill | Exponential backoff + 7-state manual resolution | Offline Engine | `TEST-OFF-002` |
| R5 | **Unauthorized Access / Escalation** | Medium | Critical | Default-deny rules; Admin SDK writes; zero self-claims | Failed auth spike & audit log alerts | Revoke token/claim + suspend account | Platform Admin | `TEST-002` |
| R6 | **Misidentified / Fake Organizations** | Medium | High | `pending_verification` default; reg number + doc check | Admin onboarding review queue | Suspend org (`organizations/:id/verify`) | Platform Admin | `TEST-FR-009` |
| R7 | **Inappropriate Volunteer Assignment** | Medium | Critical | Block hazardous self-assign; age `18+` & cert gate | Server validation rejection logs | Reassign task; revoke invalid cert | Coordinator / Org Admin | `TEST-FR-007` |
| R8 | **Sensitive Location Disclosure** | Low | Critical | 4-tier visibility; coarsened geo; EXIF strip | Automated security rule & API projection tests | Purge cached URL; rotate signed URL | Security / Admin | `TEST-SEC-004` |
| R9 | **Algorithmic Inequity (Remote Neglect)** | Medium | High | Remoteness score $\gamma$ + 50% fair floor pass | Zone fulfillment dispersion dashboard | Coordinator override with audit reason | Incident Coordinator | `TEST-ALG-003` |
| R10 | **Firestore Rule Complexity Overflow** | Medium | High | Flat composite doc IDs; $\le 2$ `get()` calls/rule; server writes | Emulator rule profiler & unit tests | Simplify to custom claims + server endpoints | Lead Architect | `TEST-002` |
| R11 | **Unexpected Infrastructure Costs** | Medium | Medium | Query limits, clustering, Blaze budget alerts, `/api/health` | GCP billing alerts + read/write counters | Disable optional features / emergency throttle | Platform Admin | `NFR-008` |
| R12 | **Storage Provisioning / Named-DB Mismatch** | Medium | Medium | Mandated `(default)` DB; graceful Storage degradation | `/api/health` `storageBucketProvisioned` check | Disable photo upload flag cleanly | DevOps / Admin | `TEST-API-HEALTH` |
| R13 | **External Map Provider Limits** | Low | Medium | OpenFreeMap primary + self-hosted Protomaps `.pmtiles` fallback + tabular alternative | Tile load error telemetry | Switch tile style URL in config / use table view | GIS Lead | `TEST-GIS-001` |
| R14 | **Data Synchronization Conflicts** | High | Medium | Optimistic `version` + 7-state outbox | `409 CONFLICT` surfaced in Sync Drawer | Operator resolves diff (retry/discard) | Field User / NGO | `TEST-004` |
| R15 | **False Operational Readiness Claims** | Medium | High | Separate config vs live DB vs flags in `/api/health` | CI health contract check | Revert banner to non-operational info mode | Platform Admin | `TEST-API-HEALTH` |
| R16 | **P1 $\rightarrow$ P2 Repository Divergence** | Medium | High | Strict single canonical repo + P2 import checklist | Git commit SHA verification | Reapply P2 UI diff onto canonical P1 branch | Engineering Lead | `P2-ACC-01` |
| R17 | **Failure to Obtain Institutional Participation** | High | High | Low-friction pilot onboarding, OCHA 3W/4W export, isolated demo mode | Pilot readiness tracking | Operate as informational/simulation tool until authorized | Program Owner | External Prerequisite |

---

## 27. P1 Implementation Sequence for ChatGPT Work

These 20 dependency-ordered work packages govern P1 execution inside the single canonical repository:

| WP | Work Package | Depends On | Key Deliverables & Checkpoint |
| :---: | :--- | :---: | :--- |
| **WP-01** | Repository, TypeScript, Vite, Tailwind, ESLint, Vitest & Playwright Setup | — | Canonical repo, lockfile, directory skeleton, Crisis Command CSS tokens |
| **WP-02** | Firebase Config, `(default)` DB, Emulator Suite & Env Separation | WP-01 | `firebase.json`, client/admin SDK wrappers, `.env.example`, `/api/health` skeleton |
| **WP-03** | Shared Domain Schemas (`src/domain/schemas`) & Resource Catalog Seed | WP-01 | Zod schemas for all 28 collections, 11 resource categories, unit multipliers |
| **WP-04** | Authentication, Custom Claims, `bootstrap-admin.ts` & RBAC Middleware | WP-02, WP-03 | Google + Email Auth, server token verification, role guards, `operationalSettings` gate |
| **WP-05** | Firestore & Storage Security Rules + Composite Indexes + Rule Tests | WP-03, WP-04 | `firestore.rules`, `storage.rules`, `firestore.indexes.json`, Emulator rule tests passing |
| **WP-06** | Organization Onboarding, Verification & Staff Management | WP-04, WP-05 | `organizations/*`, `organizationApplications/*`, `organizationMembers/*` APIs + NGO portal shell |
| **WP-07** | Incident Lifecycle, Coordinator Assignment & Relief Zones | WP-05, WP-06 | Incident 7-state FSM, GeoJSON validation, `incidentMemberships`, `reliefZones` |
| **WP-08** | Humanitarian Requirement Assessment & Relief Centres | WP-03, WP-07 | `requirements` ($R, D, C, U$), unit compatibility checks, `reliefCenters` with freshness |
| **WP-09** | Warehouse Inventory, Lot Expiry (FEFO) & Append-Only Ledger | WP-03, WP-06 | `warehouses`, `inventoryBatches`, `inventoryMovements` intake/adjust APIs |
| **WP-10** | Supply & Donation Pledges Lifecycle | WP-08, WP-09 | `pledges` CRUD, physical verification workflow, supplier portal (zero payment features) |
| **WP-11** | Allocation Engine (`ALG-003` Baseline + Optional Solver + Explainability) | WP-08, WP-09, WP-10 | Pure `src/domain/allocation` solver, infeasibility reports, unit tests passing |
| **WP-12** | Atomic Reservation & Duplication Prevention Engine | WP-11 | `allocations/:id/approve`, `reservations`, `idempotencyKeys`, 300+500 concurrency tests passing |
| **WP-13** | Volunteer Profiles, Qualification Gates & Task Matching | WP-07 | `volunteerProfiles`, `tasks`, `taskAssignments`, hazardous/age blocks |
| **WP-14** | Consignment Lifecycle, QR Generation/Scanning & Discrepancy Handling | WP-12 | 15-step `consignments`, `deliveryEvents`, opaque QR tokens, webcam/rear-cam + manual lookup |
| **WP-15** | Last-Mile Distribution Accounting & Analytics | WP-14 | `distributionEvents`, warehouse-vs-distribution metrics, CSV/JSON/GeoJSON/3W-4W export |
| **WP-16** | Citizen Assistance Requests & Duplicate Review Queue | WP-07, WP-08 | Public browse, `/api/v1/requests` (manual/GPS, EXIF strip), `duplicateReviews` UI |
| **WP-17** | GIS MapLibre Dashboard & Non-Map Accessible Tables | WP-07, WP-08, WP-16 | MapLibre + OpenFreeMap/Protomaps, clustering, 4-tier visibility, accessible table view |
| **WP-18** | Offline-First PWA, Workbox SW & 7-State IndexedDB Sync Queue | WP-14, WP-16 | `idb` outbox, compressed media queue, backoff, conflict UI, sign-out wipe |
| **WP-19** | Internationalization (`en`/`hi`), Notifications, Audit Viewer & Optional AI | WP-04..WP-18 | Full EN/HI bundles, Noto Sans Devanagari, notification center, `auditLogs` viewer, optional AI adapter |
| **WP-20** | Full Security, Stress, Playwright E2E, Simulation Seed & Vercel Deployment | WP-01..WP-19 | `seed-simulation.ts`, all automated tests green, CI/CD green, Vercel deployed & `/api/health` verified |

---

## 28. P1 Acceptance Matrix

P1 is software-complete **only** when every check below passes against genuine Firebase Emulator / live services (with any unprovisioned external dependency explicitly documented as a blocker, never faked):

| ID | Criterion | Verification Evidence |
| :--- | :--- | :--- |
| `P1-ACC-01` | All 5 portals (Citizen, Volunteer, NGO, Supplier, Admin/Coordinator) functional | Playwright E2E portal flows pass |
| `P1-ACC-02` | Genuine Firebase Auth, `(default)` Firestore & private Storage (where provisioned) | Integration tests + `/api/health` live probe |
| `P1-ACC-03` | Default-deny security rules & cross-org/cross-incident/admin-PII isolation | `TEST-002` Emulator rule suite 100% pass |
| `P1-ACC-04` | Incident 7-state lifecycle & requirement verification ($U = \max(0, R-D-C)$) | Unit + integration tests pass |
| `P1-ACC-05` | Lot-level inventory, FEFO preference, pledges isolated from $U$ & $D$ | Unit + API tests pass |
| `P1-ACC-06` | Deterministic allocation recommendations with explainability & infeasibility reports | `TEST-001` passes |
| `P1-ACC-07` | Concurrent reservation duplication guard (300+500 split = 500, 0 negative stock) | `TEST-003` race tests pass |
| `P1-ACC-08` | Volunteer qualification & hazardous self-assignment blocks | API + E2E tests pass |
| `P1-ACC-09` | 15-step consignment lifecycle, opaque QR scan/manual entry, warehouse $\neq$ distribution | E2E + API ledger reconciliation pass |
| `P1-ACC-10` | Duplicate request detection flags suggestions without auto-deletion | Unit + coordinator review E2E pass |
| `P1-ACC-11` | Offline IndexedDB 7-state queue, conflict handling & sign-out wipe | Playwright offline tests pass |
| `P1-ACC-12` | MapLibre GIS (polygons, clustering, 4-tier masking) + non-map accessible table | E2E + axe-core pass |
| `P1-ACC-13` | English & Hindi runtime switching across all portals | Playwright `en`/`hi` assertions pass |
| `P1-ACC-14` | Server-enforced operational activation flags & isolated `SIM-` simulation dataset | Flag toggle + simulation isolation tests pass |
| `P1-ACC-15` | Clean TypeScript check, production build, CI green & Vercel deployment verified | GitHub Actions green + live `/api/health` |

---

## 29. P2 Acceptance Matrix

P2 must preserve **100% of P1 acceptance criteria** without rewriting domain algorithms, backend APIs, or security rules:

| ID | Criterion | Verification Evidence |
| :--- | :--- | :--- |
| `P2-ACC-01` | Exact canonical P1 repository preserved (no forked replacement app; P1 tests intact) | `git diff` audit + full P1 test suite passes unchanged |
| `P2-ACC-02` | Full **Crisis Command** palette (`#101C28`, `#25394A`, `#F4B942`, `#E56860`, `#32B88A`, `#F2F5F7`) & restrained glassmorphism | Visual review + design token audit |
| `P2-ACC-03` | Responsive desktop map command centre & mobile touch-first workflows (`48px` targets) | Playwright `390x844` & `1440x900` visual/layout checks |
| `P2-ACC-04` | Browser-native refresh-rate-synced animations honoring `prefers-reduced-motion` | CSS/RAF audit + reduced-motion Playwright test |
| `P2-ACC-05` | Performance budgets: Public Mobile Lighthouse $\ge 95$, A11y $\ge 95$, LCP $\le 1.8\text{s}$, INP $\le 100\text{ms}$, CLS $\le 0.05$ | Lighthouse CI report on representative public routes |
| `P2-ACC-06` | Polished loading skeletons, empty states, sync-queue visibility & WCAG 2.2 AA review | axe-core 0 critical/serious + manual keyboard/screen-reader checklist |
| `P2-ACC-07` | Updated production Vercel deployment verified via `/api/health` | Production deploy + health check |

---

## 30. External Prerequisites & Explicit Limitations

### 30.1 External Operational & Provisioning Prerequisites (Not Software Deliverables)

1. **Dedicated Firebase Project & Billing:** Creation of `reliefgrid-prod` / `reliefgrid-staging`; Firebase Blaze billing approval if Cloud Storage for Firebase or high-volume Firestore quotas are required.
2. **Vercel & GitHub Accounts:** Connected canonical GitHub repository and Vercel project with encrypted server environment variables.
3. **Institutional Authorization:** Formal onboarding and verification of real DDMA/SDMA nodal officers, municipal authorities, and registered NGOs before enabling live operational flags.
4. **Legal & Regulatory Sign-Off:** Review by qualified Indian legal counsel regarding DPDPA 2023 Section 7(h) / Section 8(5) obligations, Disaster Management Act 2005 alignment, and official emergency disclaimers.
5. **Tile Provider SLA (High-Scale Events):** Confirm OpenFreeMap capacity or deploy a self-hosted Protomaps `.pmtiles` Indian-district archive on R2/S3 CDN for major state-wide disasters.

### 30.2 Explicit System Limitations

- **Cannot Replace 112 / SDRF / NDRF:** ReliefGrid coordinates supply logistics and approved volunteers; it provides zero real-time ambulance/rescue dispatch.
- **No Unverified Automated Emergency Activation:** Incidents require human official reference verification.
- **No Financial / UPI Processing:** Initial release excludes monetary donations, crowdfunding, and wallets.
- **No Guaranteed Hardware Refresh-Rate Telemetry:** Browser animations avoid artificial 60 FPS caps, but actual 90–165 Hz frame delivery depends on client GPU, browser compositor, and OS power settings.
- **Offline Allocation Latency:** Offline field devices queue requests locally (`pending_sync`); authoritative stock locks occur only upon server reconciliation.

---

## 31. Requirements Traceability Matrix

| Req ID | Summary | Architecture Component | Implementation WP | Acceptance Test(s) |
| :--- | :--- | :--- | :---: | :--- |
| `FR-001`–`FR-004` | Public incident browse, citizen request, tracking token, emergency disclaimer | `src/portals/citizen`, `api/v1/requests` | WP-16 | `P1-ACC-01`, `TEST-004` |
| `FR-005` | Bilingual English / Hindi runtime switching + Devanagari | `src/i18n`, `users.preferredLang` | WP-19 | `P1-ACC-13`, `TEST-004` |
| `FR-006`–`FR-008` | Volunteer profile, qualification/hazardous blocks, task updates | `src/portals/volunteer`, `src/domain/volunteers`, `api/v1/volunteers` | WP-13 | `P1-ACC-08`, `TEST-001`, `TEST-002` |
| `FR-009`–`FR-010` | NGO onboarding (`pending_verification`), staff, warehouses, ops | `src/portals/ngo`, `api/v1/organizations` | WP-06, WP-09 | `P1-ACC-01`, `TEST-002` |
| `FR-011` | Supplier physical pledges (no payments) | `src/portals/supplier`, `api/v1/pledges` | WP-10 | `P1-ACC-05` |
| `FR-012`–`FR-013` | Admin vs. Incident Coordinator separation; 7-state incident FSM | `incidentMemberships`, `api/v1/incidents`, `api/v1/admin` | WP-04, WP-07 | `P1-ACC-03`, `P1-ACC-04` |
| `FR-014` | MapLibre GIS, clustering, 4-tier visibility, road closures, table view | `src/gis`, `reliefZones`, `reliefCenters` | WP-17 | `P1-ACC-12`, `TEST-006` |
| `FR-015` | 11 resource categories, normalized units, recurring periods | `resourceCatalog`, `requirements` | WP-03, WP-08 | `P1-ACC-04`, `TEST-001` |
| `FR-016`, `ALG-001`–`004` | $U=\max(0,R-D-C)$, FEFO, fairness-weighted allocation & explainability | `src/domain/allocation`, `api/v1/allocations/recommend` | WP-11 | `P1-ACC-06`, `TEST-001` |
| `FR-017` | Atomic reservation concurrency control (300+500 split) | `api/v1/allocations/:id/approve`, `reservations`, `idempotencyKeys` | WP-12 | `P1-ACC-07`, `TEST-003` |
| `FR-018`, `ALG-006` | Duplicate request detection queue without auto-delete | `src/domain/duplicates`, `duplicateReviews` | WP-16 | `P1-ACC-10`, `TEST-001` |
| `FR-019` | Lot-level inventory & append-only movement ledger | `inventoryBatches`, `inventoryMovements` | WP-09 | `P1-ACC-05`, `TEST-001` |
| `FR-020`–`FR-021` | 15-step consignment, opaque QR, warehouse $\neq$ community distribution | `consignments`, `deliveryEvents`, `distributionEvents` | WP-14, WP-15 | `P1-ACC-09`, `TEST-004` |
| `FR-022` | Relief centre capacity freshness & visibility gating | `reliefCenters` | WP-08 | `P1-ACC-04` |
| `FR-023`, `OFF-001`–`002` | Installable PWA, IndexedDB 7-state sync queue, EXIF strip | `src/offline`, Workbox SW | WP-18 | `P1-ACC-11`, `TEST-004` |
| `FR-024` | 9 server-enforced feature controls + emergency kill switch | `operationalSettings/global`, API middleware | WP-04, WP-20 | `P1-ACC-14`, `TEST-002` |
| `FR-025` | CSV, JSON, GeoJSON, UN OCHA 3W/4W import/export | `api/v1/interop` | WP-15 | `TEST-001` |
| `FR-026` | Optional AI adapter (disabled by default; untrusted output) | `api/v1/ai` | WP-19 | Unit + flag-off regression |
| `FR-027` | Private Firebase Storage for photos/docs (billing prerequisite) | `storage.rules`, `/api/health` | WP-05, WP-16 | `TEST-002`, `P1-ACC-02` |
| `SEC-001`–`SEC-008` | Default-deny rules ($\le 2$ `get()`), Admin PII shield, audit logs | `firestore.rules`, `api/v1/_lib` | WP-04, WP-05 | `TEST-002`, `TEST-003` |
| `NFR-001`–`008`, `UX-001`–`004` | Crisis Command UI, 60–165 Hz native motion, WCAG 2.2 AA, budgets | `src/components`, Tailwind config, Vite chunks | WP-01 (P1) & P2 | `P2-ACC-02`–`06`, `TEST-005`–`006` |

---
*End of `RELIEFGRID_BLUEPRINT.md` — Authoritative P0 Architecture Specification.*
