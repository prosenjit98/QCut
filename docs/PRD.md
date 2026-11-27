# QCut — Product Requirements Document (PRD)

<p align="center"><img src="assets/qcut-logo.png" alt="QCut logo: a purple-to-magenta Q whose tail is a pair of scissors, followed by the word Cut" width="240"></p>

> **Your turn, on time.** Live walk-in queues for barbershops, beauty parlours and unisex salons in India. **Pilot city: Kolkata.**

| Field | Value |
|---|---|
| Product | QCut |
| Document version | 0.5 |
| Date | 2026-11-25 |
| Status | Draft, decisions accepted — ready for build planning |
| Owner | Product Owner, QCut |
| Surfaces | React Native app (Android, iOS; phone and tablet) for customers and salon owners · Next.js web app for QCut admins only · NestJS API |
| Sibling | Okidoc (clinic queues). Same stack and theme, **far fewer features** |

### Change log

| Version | Date | Author | Notes |
|---|---|---|---|
| 0.1 | 2026-11-24 | Product | First draft. |
| 0.2 | 2026-11-24 | Product | Round-1 critique applied (§16.4). Per-day serialisation, chair states, travel buffer, safe undo, Break, business-day cutover. Scope cut: P0 requirements 73 → 39, business rules 45 → 24, config keys about 48 → 21. |
| 0.3 | 2026-11-25 | Product | **Pilot city is Kolkata** (§1.6): Bengali + English + Hindi, three pilot zones, the 2027 peak calendar, and metrics sized for one city. **Round-2 critique applied (§16.5).** Miss finalisation is defined. "I'm here" gets a soft location check, and joins with no location fix are capped. Owner presence is now heartbeat + push acknowledgement instead of the socket connection. Undo moves are in the transition table, and there's a new **Restore** action and a "Done & removed today" list. New liveness and fairness invariants. A per-customer lock and a database unique index enforce one active entry per customer. Timers are stored in the database. Config resolution is made precise. Personal data is kept out of the append-only logs, and the sealed compliance log gets its own requirement (ADM-09). Field agents get a restricted role. Places autocomplete moves to Phase 2. Decisions that were buried in the text are now listed for the owner. **Counts:** 40 P0 requirements, 24 business rules, 21 config keys. |
| 0.4 | 2026-11-25 | Product | **The owner accepted all recommendations.** The 8 sign-off items and 4 blocking questions are now decided and written into the requirements and rules. §15.3 is now a decisions log (L1–L12). The join radius default is **6 km**. Public ratings show from 5. Customers are 18+ only. There's no gender gating. Admin role conversion is an audited support action. The phone's role is bound for 30 days after deletion. Owners see a count-only cross-salon miss badge. The owner app is online-only. A legal entity comes first, the Play account is an organisation account, and the grievance officer and support contact are required. **§14 is now a dated plan:** soft launch 1 Mar 2027 and Puja-ready by 15 Sep 2027, with the 31 Dec 2026, 27 Jan 2027 and 13 May 2027 deadlines as milestones. §15.4 holds only non-blocking questions, plus an "owner to supply before launch" checklist (OS-1 to OS-5). |
| 0.5 | 2026-11-25 | Product | **No chair is reserved (D-40).** The owner's rule: whichever chair gets empty first takes the next person in line. Chairs are only **FREE / BUSY**; a call holds no chair, and fillChairs keeps outstanding calls ≤ FREE active chairs. Start (called or serve-now) takes the **lowest-numbered FREE chair**, or one the owner picks. A serve-now that leaves fewer FREE chairs than calls misses the oldest expired call (T11), else un-calls the most recently called (T5, correction "You're next — we'll call you when a chair is free"). Reducing chairs switches off FREE chairs only. Customers are never sent a chair number: Your turn and the WhatsApp/SMS fallback say "please come in" (the SMS DLT template text changed and must be re-registered before launch). Rewritten: D1, QUE-02, CUS-02/03, Chair (§5), NEAR, T4–T7, T11, T14, T16, T18–T21, I2/I3/I7, BR-04/06/07/12, §8, A1, A4–A7, A16–A18, A23; new A30. **Also shipped in this release (QA fixes):** Undo is latest-only across the business day; owner-specific consent bullets; verification status refreshes (on focus or foreground, a 60 s poll while SUBMITTED, and a `salon.status` socket event); area → PIN autofill in Salon details; a persistent "is back" badge and a visible **Back in line** on Missed rows; plural forms ("1 person in line", "No one in line"); localised times and dates (Bengali digits in bn; Latin digits in hi, per Constitution Art. 343's "international form of Indian numerals" and Indian Hindi app convention); lower-only owner settings show the effective max (the admin ceiling) and disable + at it. |

## Table of contents

1. [Overview](#1-overview) · 2. [Roles](#2-personas-and-roles) · 3. [Surfaces](#3-platforms-and-surfaces) · 4. [Functional requirements](#4-functional-requirements) · 5. [Domain model](#5-core-domain-model) · 6. [Key flows](#6-key-user-flows) · 7. [Business rules and queue engine](#7-business-rules-and-queue-engine) · 8. [Notifications](#8-notifications-ntf) · 9. [NFRs](#9-non-functional-requirements-nfr) · 10. [Compliance](#10-compliance-and-legal) · 11. [Architecture](#11-proposed-technical-architecture) · 12. [Design](#12-design-system-notes) · 13. [Metrics](#13-success-metrics) · 14. [Release plan and backlog](#14-release-plan) · 15. [Risks, decisions and questions](#15-risks-assumptions-and-open-questions) · 16. [Appendix](#16-appendix)

## 1. Overview

### 1.1 Problem

Most haircuts, shaves, threading and facials in India happen in small neighbourhood shops that run on **walk-ins**. The queue is whoever is on the bench, and the order lives in the barber's head.

**Customers** don't know the wait until they arrive, and it's worst on Sundays and before festivals and weddings. They wait 30–90 minutes, or leave and lose their place. They can't tell which nearby salon is open and quiet right now, and women choosing a parlour don't want their phone number handed around.

**Owners** lose customers who see a full bench and walk away, and they have to settle "who came first" arguments. Booking apps assume appointments, staff calendars and online payment, but a 1–3 chair shop works on walk-ins and cash.

### 1.2 Vision and goals

QCut is a **live walk-in queue**: **Customers** find a nearby salon, see the line and a wait range, join **today's** queue, and arrive just before their turn. **Owners** run one queue on a phone or counter tablet. App customers and walk-ins share it, and the next person is called automatically when a chair frees up. **Admins** tune features from the web without an app release.

| # | Goal |
|---|---|
| G1 | Cut the time customers spend sitting in the salon, measured as arrival → start (§13). |
| G2 | One tap per event and **zero typing** for owners, including walk-ins. |
| G3 | Discover nearby salons by type (barbershop, beauty parlour, unisex), open status and wait. |
| G4 | Capture feedback after completed services only. |
| G5 | Admins can switch and tune features globally and per salon, live. |
| G6 | Work in Kolkata first: low-end Android, patchy data, Bengali, WhatsApp habits, privacy for women. |

### 1.3 Non-goals (v1)

| Not in v1 | Why |
|---|---|
| Appointments or time slots | The owner's rule is to join only an active daily queue. Bridal and long services show "Call to book". |
| Payments, deposits, refunds | Customers pay cash or UPI at the counter. A refundable deposit is a backlog item with a trigger (§14.1). |
| Per-barber queues, staff accounts, multi-salon owners | One shared queue and one owner login per salon (§2.1). |
| Family profiles, records, AI, chat | Okidoc features a salon doesn't need. **Party size** covers "me and my two sons". |
| Public written reviews, rating sort | Feedback is private. Only the average and count are public, behind a flag (FBK-02). |
| Ads, subscriptions, commission | v1 is free while we build density. Revenue is an open question (Q1). |
| Salon console on the web | The owner's decision: web is admin-only. Static legal pages are the only exception (§3). |

### 1.4 Market context and positioning

*All figures are estimates; sources are in §16.3.* **Market:** salon services are about **USD 11.7–12.6 bn (2024–25)** [S1, S2]. The sector is mostly unorganised (about 72–80%, from dated sources) [S3, S4]. **Shop size:** we found **no source for chairs per shop**. We assume **1–3 chairs run by an owner-operator** (A2). **Service times:** a men's haircut takes about 15–45 min and a shave about 20–30 min [S5, S6]. Bridal make-up takes about 2.5 h [S7], so it isn't a queue service.

| Product | Good at | Gap for our market |
|---|---|---|
| Great Clips Online Check-In (US) [S8, S9] | Nearby waits, an alert about 15 min before your turn, next available stylist | Single chain; users report estimates far off reality |
| Waitwhile, NextMe, Zenoti [S10] | Waitlists with SMS | Paid SaaS with no consumer discovery |
| Booksy, Fresha [S5, S10] | Booking marketplaces | Appointment-first |
| Baari, NumberApp, NoQue, DINGG (India) [S11, S12] | Live wait, QR join, salon suites | Small or generic. No privacy-for-women design, abuse handling or configurability |
| Urban Company at-home salon (Kolkata) [S30, S31] | Large at-home network across Kolkata | A different job (service at home); reported to be taking growth from salon chains |

**Position:** free customer discovery plus the simplest owner queue. Walk-in first, privacy-first, honest about waits.

### 1.5 Key decisions

| # | Decision | Why | Rule |
|---|---|---|---|
| D1 | One shared queue per salon. Chairs are FREE / BUSY, with **no reservations**: whichever chair is free first takes the next callable person (D-40) | Fits 1–3 chair shops; no staff identities needed; no chair sits idle waiting for one person | BR-04, BR-06, BR-07 |
| D2 | Every queue command is serialised and checked against invariants, including **liveness** (no idle chair while someone callable waits) | Simultaneous taps and races can't corrupt the queue or stall it | BR-03 |
| D3 | App customers aren't called before they **could** have arrived, unless their arrival is confirmed | A remote joiner can't be "missed" while still travelling | BR-06, BR-18 |
| D4 | One active entry per customer, across all salons | Stops people holding places in several queues | BR-11 |
| D5 | A walk-in is **one tap**; the name is optional | Owners have wet hands; walk-ins will be most entries at first | QUE-04 |
| D6 | Location is a **trust signal** checked at join and at "I'm here". An unconfirmed entry is called only after its arrival is confirmed | Indoor GPS is poor; a hard refusal blocks real customers | BR-18 |
| D7 | Misses are counted when the rejoin window ends. Auto-block is **off** until the data says otherwise | Gather evidence before penalising | BR-19 |
| D8 | The owner app is **online-only** for queue actions. Presence = heartbeat + push acknowledgement | Offline writes would break immutable tokens; socket drops aren't real absence | QUE-08, BR-16 |
| D9 | A small config core (21 keys) on an engine that can grow without schema change | Highly configurable, without a settings maze | §4.9, BR-24 |
| D10 | Owners never see phone numbers; no names are shown publicly; female salons get a privacy board | Safety and privacy | BR-22 |

### 1.6 Pilot: Kolkata

**Language: Bengali, English and Hindi at launch, all three in both apps.** **Population:** the 2011 census gives Kolkata as about **61% Bengali, 23% Hindi and 13% Urdu** speakers [S32]. **Why Hindi too:** Hindi covers most of the non-Bengali population. Its strings already exist from v0.2, so the extra cost is translation QA. Urdu script is in the backlog. **Defaults:** Bengali is the default when the device locale is Bengali; otherwise the user picks on the welcome screen. **SMS OTP stays in English:** Bengali SMS is Unicode, which allows 70 characters per segment instead of 160 and roughly doubles cost. WhatsApp templates are in all three languages. **Fonts and layout:** Noto Sans Bengali and Noto Sans Devanagari, subset and bundled. Bengali uses a line height of at least 1.4 for conjuncts. No fixed-width buttons. Truncation is tested at 1.3× English length and at system font scale 1.3 on a 2 GB Android phone.

**Pilot geography: three zones of enabled areas** (ADM-07):

| Zone | Areas | Why |
|---|---|---|
| **A: South Kolkata (KMC)** | The Ballygunge–Gariahat–Jadavpur–Tollygunge–Behala belt | Dense neighbourhood salons and parlours with mixed incomes. Core of the pilot (about 55% of seed salons) |
| **B: Salt Lake and New Town** | Bidhannagar and New Town (outside KMC) | Planned grid with good GPS and many smartphone-first commuters. About 30% of seed salons |
| **C: Stress-test cluster** | One north Kolkata cluster (Shyambazar–Hatibagan) | Narrow, dense lanes where GPS is weak and shops are older. About 15% of seed salons. It deliberately tests BR-18 |

**Expansion:** Howrah (a separate municipal corporation across the river) and the rest of north and central KMC follow once Zone C's APPROXIMATE share is at most 25% (§14.1). **Distance:** Kolkata traffic is slow, so the travel buffer uses **4 min/km** (an internal setting). The default join radius is **6 km** (L4). **GPS in dense lanes:** fixes are expected to be poor (multipath). "I'm here" therefore accepts 300 m plus the reported accuracy (capped at 300 m), and Zone C measures the real figures.

**2027 peak calendar** (the panjika and moon sighting shift dates; confirm against the West Bengal holiday list each year):

| Window (2027) | Effect on QCut |
|---|---|
| **Magh–Falgun wedding season**, about mid-Jan to mid-Mar [S33] | Parlour rush. Bridal isn't queueable, but grooming walk-ins rise |
| **Eid al-Fitr**, about 9–10 Mar (moon-dependent estimate) | Late-night barbershops on Chand Raat. Handled by the business-day cutover (BR-01) |
| **Poila Baishakh**, 14 Apr [S34] | Peak on the eve |
| **Baishakh–Jyaishtha wedding season**, mid-Apr to mid-Jun [S33] | Parlour rush |
| **Eid al-Adha**, about 16–17 May (estimate) | Barbershop peak on the eve |
| **Jamai Sasthi**, 9 or 10 Jun [S35] | Men's grooming spike. The state has declared half-day holidays for it before [S36] |
| **Durga Puja**: Shashthi 5 Oct to Dashami 9 or 10 Oct [S37] | The run-up from Mahalaya to Shashthi is the heaviest. Hours vary and shops close during the Puja days, which owners set with "Closed today" or Break. **Load-test target (NFR-10)** |
| **Kali Puja / Diwali**, 28–29 Oct [S38] | Peak on the eve |
| **Bhadra and Ashwin–Kartik** (about Aug–Oct) [S33] | Weddings are generally avoided, so parlour demand is lower outside the Puja run-up |

**Weekly pattern:** Sunday mornings are the peak. **Closures:** under West Bengal's shops law, a shop closes on one weekly day (with a half-day option), and the state can notify the day by area [S39]. We couldn't verify current area patterns, including the reported Thursday half-day closures in some markets. So we **don't hard-code** them: each salon sets per-day ranges, weekly offs and half-days (SAL-02).

**Kolkata market notes** (sourced, limited): **Chains:** Jawed Habib, Looks Salon (reported to be expanding in eastern India) and Neel Davids (premium) are present [S40, S41, S42]. **At-home services:** Urban Company runs a large at-home "Salon Prime" network, and at-home services are reported to be taking growth from chains [S30, S31]. **Neighbourhood shops:** we found **no data on neighbourhood barbershops or parlours** in Kolkata. Pilot interviews will establish chairs per shop and walk-out baselines.

## 2. Personas and roles

| Role | Who | Surface | Needs |
|---|---|---|---|
| **Customer** | 18+ only (L7); brings children as party members | Mobile | Find an open salon, join, arrive on time, rate the visit |
| **Salon owner** | Owner of a **male salon (barbershop)**, **female salon (beauty parlour)** or **unisex salon**; often also the main barber | Mobile (phone or counter tablet) | Open the queue, add walk-ins, run chairs, see feedback |
| **Admin** (`SUPER_ADMIN`) | QCut operations | Web | Verify salons, configure, handle abuse and support |
| **Field agent** (`AGENT`) | QCut onboarding staff | Web (on a phone) | Create draft salons and capture on-site pins only (ADM-04) |
| *Walk-in (not a user)* | Someone at the shop without the app | — | Gets a token, optionally with a first name |

### 2.1 "One phone number, one role": consequences (owner decision)

| Situation | v1 behaviour |
|---|---|
| An owner wants a haircut elsewhere | They **walk in** (and are added as a walk-in), or they **use a separate number**. |
| Barbers who aren't the owner | The owner is signed in on up to **2 devices** (for example a phone and a counter tablet). An **owner PIN** protects settings and destructive actions (SAL-04). |
| An owner with two branches | One salon per account. The second branch registers with **another phone**. |
| Wrong role chosen at sign-up | An **audited support action** (ADM-05): an admin converts the role for mistaken sign-ups only, when the account has no active entry or salon (L1). |
| Delete and re-register to switch role | The phone's role is **bound for 30 days** after deletion (L2). |

## 3. Platforms and surfaces

**Mobile app:** bare React Native, one binary. After OTP the user picks **I'm a customer** or **I own a salon**. The choice is permanent. **Admin portal:** Next.js, for QCut staff only (`SUPER_ADMIN`, `AGENT`). There's no salon console on the web. **Static public pages:** privacy, terms, grievance officer and an **account-deletion request form**, which Google Play requires [S20]. They have no login. **API:** NestJS, REST + Socket.IO.

| Role | Phone | Tablet | Admin web | Static pages |
|---|:-:|:-:|:-:|:-:|
| Customer | ✅ | ✅ | — | ✅ |
| Salon owner | ✅ | ✅ (counter "board mode") | — | ✅ |
| Admin / Agent | — | — | ✅ (Agent: limited) | ✅ |

## 4. Functional requirements

**All 40 requirements below are P0.** Everything else is in the **Phase 2 backlog** (§14.1). Optional features carry a flag, and the API enforces flags.

### 4.1 Onboarding and authentication (AUTH)

| ID | Requirement |
|---|---|
| AUTH-01 | **Welcome and language:** on-dark logo variant (§12), tagline, **Get started** / **I have an account**, and **Bengali / English / Hindi** chips (§1.6). All strings are externalised. |
| AUTH-02 | **Phone + OTP:** +91; 6-digit code, valid for 5 min; **at most 4 sends per 15 min** (1 + 3 resends, ≥ 30 s apart). **Channel:** WhatsApp authentication first, then SMS (English, DLT) if not delivered in 20 s. The channel that last worked for this number is tried first. The SMS template carries the **SMS Retriever app hash** so Android can read the code automatically. **Abuse caps:** per-IP and global hourly OTP caps, with an alert. **When:** OTP is needed only at sign-up, on a new device, or after sign-out; the rotating refresh token lasts 360 days idle. **No password.** **Devices:** owner 2, customer 1, enforced on the server. *Why:* passwords are friction for first-time smartphone users, and OTP costs money. |
| AUTH-03 | **Role, consent, profile:** a permanent role choice, confirmed. Terms and an itemised privacy notice in the chosen language. An **optional** turn-alert fallback: WhatsApp, SMS or None (BR-16's channel rules). Customers confirm 18+ and see "Bringing a child? Add them to your party." Customers set a display name. The owner's name is private. |
| AUTH-04 | **Deletion and support:** delete in the app or through the web form. **Customer deletion:** any active entry first becomes LEFT. **Owner deletion:** not allowed while a queue is open; otherwise the salon is ARCHIVED and hidden, and its profile and photos are purged after 30 days (§10.2). Account always shows the **support email and WhatsApp number** (owner to supply, OS-3). |

### 4.2 Discovery (DSC)

Customer tabs: **Explore · My queue · History · Account**.

| ID | Requirement |
|---|---|
| DSC-01 | **Explore list:** the area comes from coarse location or from QCut's area list. Outside the enabled zones it shows "QCut isn't in your area yet". **Card:** thumbnail, name, type badge, straight-line distance, status (Open / Online joins off / On break till 2:30 / Salon not responding / Closed / Not opened today), "N in line (M people)", wait range, rating average and count (FBK-02), and "Open till 1 AM". **Filters:** type, Open now, distance. Sorted by nearest, with name search. Refreshes on pull or every 60 s. |
| DSC-02 | **Map view** *(flag `discovery.map.enabled`)*: Google Map pins coloured by status, with a card on tap. The list is the fallback. Kept in v1 because the owner asked for nearby discovery. |
| DSC-03 | **Salon detail:** photos, type, address, mini-map + **Directions** (deep link), hours by day (including past midnight), today's snapshot, and services with durations and optional "from ₹" prices. Non-queueable services show "Call to book". Also the rating (flag), the phone if shown, and **Join** or the reason it isn't available. |

### 4.3 Customer queue (CUS)

| ID | Requirement |
|---|---|
| CUS-01 | **Join:** optional services, party size and a note (≤ 80 characters). Location check per BR-18, with a one-time precise prompt. **Notifications must be on**, or the customer ticks "I'll keep QCut open". **Confirmation:** token, position, wait range, **"Arrive by HH:MM"** and the missed-turn rule. Each BR-17 failure has a specific message. |
| CUS-02 | **My queue (live):** large token, status (Waiting / Near / Your turn / In service / Missed), position, entries ahead, wait range (the **later** of the ETA and Arrive-by), and "Updated 20 s ago". **Banners:** salon not responding, break, stale queue. **I'm here** is available from **Waiting onwards** and runs the arrival check (BR-18). An unconfirmed arrival shows "The salon will confirm you". |
| CUS-03 | **Alerts:** Near (once). Your turn ("It's your turn — please come in", full screen, vibration, grace countdown; **no chair number**). **Corrections** are always sent ("You're next — we'll call you when a chair is free", "You're back in line"). If a turn push isn't **acknowledged** within 60 s, the customer's fallback channel is used (BR-16). |
| CUS-04 | **Leave / Give up:** Leave while Waiting or Near (including when called), with a confirmation. Give up while Missed. Both release the one-entry lock at once. Miss rules are in BR-19. |
| CUS-05 | **Missed and rejoin:** explains what happened. **I'm here** asks the owner to tap **Back in line**, then shows "Welcome back, you're 3rd", or explains why rejoining isn't possible. |
| CUS-06 | **Outcomes and history:** Removed and Day closed messages give a reason category and nearby salons. A correction is sent if the entry is restored. Completed (not auto-completed) leads to Rate. History covers 12 months, with the customer's own 30-day miss count and a gentle warning at the threshold. |

### 4.4 Salon setup (SAL)

Owner tabs: **Queue · Salon · Feedback · More** (More = account, support, PIN, deletion).

| ID | Requirement |
|---|---|
| SAL-01 | **Register salon:** name, type, **manual address** plus area and PIN from QCut's area list (MAP-02), chairs (1–20), a **shop-front photo with the signboard** (required) and up to 5 more. **The pin is captured on site:** "I'm at my shop now" needs a precise fix of 50 m or better. Otherwise the salon stays **unlisted until an agent sets the pin** (ADM-04). It gets a `QC-XXXXX` code. An owner can also **accept an agent-created draft** with OTP, then review and submit. |
| SAL-02 | **Hours and business day:** each weekday is closed or has up to 2 ranges. Ranges may cross midnight but must end before the cutover (BR-01). Half-days, a weekly off, and **Closed today** with a reason (Puja, Eid, wedding duty). |
| SAL-03 | **Services:** start from a template per salon type or add custom ones. Each has a name, duration, optional "from ₹" price and a **Queueable** switch. |
| SAL-04 | **Privacy and protection:** salon phone with "Show to customers" (off by default for female salons). **Privacy board** (on by default for female salons). A "Women & kids only" label. A **4-digit owner PIN** protects the Salon, Feedback and More tabs and destructive actions (Close now, delete). The PIN is set at registration and **reset by OTP**. |
| SAL-05 | **Status and settings:** a verification banner (status values in §5). The **walk-in queue works before verification**. The **3 owner-editable keys** (§4.9) are shown; locked values say "Set by QCut". |

### 4.5 Queue console (QUE)

Works one-handed on a 5.5" phone and two-pane on a 10" tablet. Targets are at least 56 dp, labels are icon-first, and **no action needs typing**.

| ID | Requirement |
|---|---|
| QUE-01 | **Open queue and chairs:** Open with "chairs working today" (warns on a closed day). Chairs can change at any time (BR-04). **Board mode** on the counter tablet keeps the screen on and the app in the foreground. |
| QUE-02 | **Board:** header (business day, clock, status, counters Waiting · Serving · Done · Missed, and "N in line (M people)"). **Chair row:** each chair by its physical number, as *Free* / *Busy #12* (name or initial, elapsed time and **Done**). **Up next:** called people with their grace countdown, **Start** (lowest free chair, with an optional "Other chair") and **Not here**. **Waiting list:** token, name or initial (privacy board), App/Walk-in, party size, services and note, plus badges for **I'm here (unconfirmed)**, **Location not confirmed** and **Missed n× in 30 days**. A **Missed** list, with a persistent **"is back"** badge when a missed customer taps I'm here and a visible **Back in line** button on each row. A collapsed **"Done & removed today"** list (completed, removed and left entries, with the time and reason). |
| QUE-03 | **One-tap actions:** Start, Done, Not here, Back in line, Recall now, Return to line, Walked out, Remove (reason optional, defaults to "Other"), **Restore** (from "Done & removed today"), **Confirm arrival**, Call next (only when auto-call is off) and Nudge (app entries only, at most once per 2 min). The rules are in §7.2. |
| QUE-04 | **Walk-in:** **one tap → "Walk-in #17"**, added at the back. First name (≤ 20 characters) and party size are optional. Allowed while Open, including when online joins are off and during a break. |
| QUE-05 | **Undo:** a 10 s snackbar for Start, Done, Not here and Remove, on any owner device (T18–T21). |
| QUE-06 | **Online joins and Break:** a daily **Stop online joins** toggle. **Break until HH:MM** freezes calls and grace, adds to the ETA, notifies Near and called customers, and can be ended early. |
| QUE-07 | **Close:** "Serve remaining, then close" or "Close now". The confirmation names the app customers on their way. A same-business-day **Reopen** is available. There's a day summary. |
| QUE-08 | **Online-only (L5):** queue actions need a connection. **Offline:** the board shows a read-only cache with "Offline: keep serving, tap Done when back". On reconnect: "You were offline 6 min. Check the chairs." **Stale reminder** after 25 min with no action while people wait. *Why online-only:* every action drives server calls to customers who aren't in the shop. Offline writes would need provisional tokens, and replay conflicts are the riskiest code we could write. Presence is BR-16. |

**Acceptance criteria (QUE):** With auto-call on, **Done** frees the chair and calls the next callable entry in one tap. A walk-in is one tap, and a busy hour needs zero typing. Two devices agree within 2 s (p95). The second of two concurrent taps sees "Already done". A mistaken Remove is restored from "Done & removed today" to its original place.

### 4.6 Feedback (FBK)

| ID | Requirement |
|---|---|
| FBK-01 | **Rate your visit** *(flag `feedback.enabled`)*: only for COMPLETED app entries that were **not** auto-completed or walked out. Only the account holder can rate, within 72 h; the prompt comes 20 min after Done. 1–5 stars, optional tags (per salon type) and an optional comment (≤ 300 characters; phone numbers and URLs stripped). One per entry, editable for 7 days. **Comments are private** to the owner and admins. |
| FBK-02 | **Feedback view and rating display:** the owner sees the average, star breakdown, tag counts and comments with a **date only (no name)**, and can report a comment. Publicly, only the **average and count** are shown, when `ratings.show_in_discovery` is on (default on, L6) and there are ≥ 5 ratings. |

### 4.7 Admin portal (ADM)

| ID | Requirement |
|---|---|
| ADM-01 | **Dashboard (5 tiles):** salons open, people waiting, entries today (app vs walk-in), 7-day app missed rate, verification backlog. Filter by zone. |
| ADM-02 | **Configuration:** catalogue (§4.9), the effective value per salon with its source, Global or Salon admin values, **lock** at either scope, a required note, history with revert, and live push. |
| ADM-03 | **Salons:** search and detail (profile, photos, pin on a map, owner, queue history, **7-day missed and removal rates**, feedback). **Actions:** verify, request changes, reject, **suspend** (BR-20), force-close a queue, transfer, archive. |
| ADM-04 | **Assisted onboarding (`AGENT` role):** an agent creates a **draft salon**, captures the on-site pin (≤ 50 m) and photos for an owner's phone, and sees only their own drafts. The owner accepts with OTP on **their own phone** (SAL-01). Agents can't search users, see config or customers, or verify. |
| ADM-05 | **Customers and accounts** (`SUPER_ADMIN`): exact-phone search (audited), entries, miss count, void a miss, **manual block** (restriction reason ADMIN), lift a cool-off, force logout, and role conversion for mistaken sign-ups as an **audited support action** (reason and ticket required; L1). |
| ADM-06 | **Feedback moderation:** filter low or reported ratings, **hide a comment**, **exclude a rating** (fraud) with a reason. The average recalculates. |
| ADM-07 | **Reference data:** city and **zones** (the enabled-area lists, §1.6); areas (with Bengali names); salon types; service templates and durations; feedback tags; **read-only notification templates** with their DLT and WhatsApp IDs. |
| ADM-08 | **Access and audit:** email + password (no authenticator step, owner decision 2026-11-27), with a 30-min idle timeout and rate-limited sign-in. Roles are `SUPER_ADMIN` and `AGENT`. Every write is audited, with **personal-data fields stored as field name + hash** (BR-22). |
| ADM-09 | **Retention and compliance log:** purge jobs implement §10.2. A **sealed compliance log** (DPDP Rule 8(3)) is encrypted and append-only. Two named roles can read it, every read is audited, it's used only for Seventh Schedule requests, and entries are **erased 1 year after processing**. **Live before 13 May 2027.** *Acceptance:* a purged walk-in name is absent from the live store and events but present in the sealed log. A sealed-log read without an approved request ID is refused and alerted. A 1-year-old record is gone. |

### 4.8 Maps and location (MAP)

| ID | Requirement |
|---|---|
| MAP-01 | **Maps:** Google Maps SDK on Android and iOS (`react-native-maps`). Under India pricing, mobile native map loads are **$0** [S16]. The admin web uses Dynamic Maps (70,000 free a month). The **pin is an owner device fix** stored as QCut data (legal check, Q5). We keep Google attribution, scrape no Google content, use straight-line distances, and link out for Directions. **No Distance Matrix, Routes or Nearby Search APIs.** |
| MAP-02 | **Address and keys:** v1 uses a **manual address** plus area and PIN from QCut's list. **No Places Autocomplete or Geocoding in v1.** *Why:* the pin is an on-site fix, so the address is only for humans; Bengali addresses are typed anyway; and this avoids Place Details cost and the 30-day caching limits [S18]. Autocomplete is in the backlog with a trigger. **3 restricted keys:** Android (package + SHA-1), iOS (bundle ID) and admin web (referrer). Keys are never committed. Quotas and budget alerts are set. Owner checklist in §11.3. |
| MAP-03 | **Permission and trust:** **foreground only**. Coarse location for discovery. Precise location only at join, at "I'm here" and for the pin. One-time precise access uses the Android 17 location button or iOS temporary full accuracy. File the Play precise-location declaration ("search nearby") with the **first** Play submission. It's mandatory from 27 Jan 2027 [S19] (§14 M7). Trust is decided by BR-18, and every refusal reason is logged. |

**Acceptance criteria (join, trust and feedback):** A fix with `distance − accuracy > radius` is refused with the radius in the message. A location-denied join while 2 unconfirmed no-fix entries already exist at that salon is refused with "Ask the salon to add you". "I'm here" 2 km away gives "The salon will confirm you" and doesn't make the entry callable. An auto-completed entry gets no rating prompt.

### 4.9 Configuration and feature flags

**Definitions:** **ConfigDefinition** lives in code (`packages/shared`): key, type, default, min/max, scopes, `ownerEditable`, `ownerDirection` (any / lower-only), `effective` (live / next business day), `exposed`, `clientVisible`. **ConfigValue** has one row per (key, scope, scopeId, **source** ADMIN or OWNER): value, `locked` (admin rows only), note, by, at. **ConfigChange** is the audit record: key, scope, scopeId, source, old, new, note, by, at.

Resolution is in BR-24. New scopes (City, Salon type) are new enum values, with **no schema change**. Every optional feature has a flag.

**Admin-exposed keys (21).** ✅ marks the 3 owner-editable keys. "Next day" means the change applies from the next business day.

| Key | Default | Range | Scopes | Owner |
|---|---|---|---|:-:|
| `queue.remote_join.enabled` (admin kill switch; owners use the daily toggle) | true | bool | G, S | — |
| `queue.auto_call` | true | bool | G, S | ✅ |
| `queue.missed_grace_min` | 5 | 2–30 | G, S | ✅ |
| `queue.max_per_chair` (line limit = value × chairs) | 10 | 2–30 | G, S | ✅ lower only |
| `queue.join_radius_km` | 6 | 0.5–15 | G, S | — |
| `queue.near_minutes` | 25 | 10–60 | G, S | — |
| `queue.rejoin_after` (K) | 2 | 0–5 | G, S | — |
| `queue.rejoin_window_min` (0 = no rejoin) | 60 | 0–240 | G, S | — |
| `queue.last_join_before_close_min` | 30 | 0–120 | G, S | — |
| `queue.party_size_max` (1 = off) | 3 | 1–6 | G, S | — |
| `queue.auto_miss_on_grace_expiry` | false | bool | G, S | — |
| `queue.day_cutover` (next day) | 04:00 | 02:00–05:00 | G, S | — |
| `abuse.auto_block.enabled` | **false** | bool | G | — |
| `abuse.miss_limit` (in 30 days) | 3 | 2–10 | G | — |
| `feedback.enabled` | true | bool | G, S | — |
| `ratings.show_in_discovery` | true (L6) | bool | G, S | — |
| `discovery.map.enabled` | true | bool | G | — |
| `salon_types.enabled` (next day) | MALE, FEMALE, UNISEX | enum list | G | — |
| `verification.required_before_listing` | true | bool | G | — |
| `notify.turn_fallback` (allowed channels) | WHATSAPP, SMS | none / WHATSAPP / SMS / both | G | — |
| `eta.show` | true | bool | G, S | — |

**Internal tunables** (`exposed=false`; changed by engineering without a release): **OTP:** WhatsApp → SMS after 20 s; 4 sends / 15 min. **Travel:** 4 min/km, capped at 60 min. **Undo, nudge, hold:** undo 10 s; nudge interval 2 min; Return-to-line hold 60 s. **Grace and misses:** Not-here window min(2 min, grace/2); Give-up window 5 min. **Staleness and closing:** stale after 25 min; CLOSING waits up to 30 min for missed entries; auto-close after 30 min idle. **Owner presence:** heartbeat every 60 s; ping after 3 min of silence; freeze calls after 5 min offline; block joins after 10 min; auto-miss needs presence within 2 min. **Turn alert:** fallback after 60 s unacknowledged. **Location:** fix age ≤ 2 min; confirmed accuracy ≤ 500 m; I'm-here radius 300 m + accuracy (accuracy capped at 300 m); pin accuracy ≤ 50 m; ≤ 2 unconfirmed no-fix entries per salon; duplicate radius 30 m. **ETA learning:** last 30 completions, 3–120 min each, active after 8; ETA widens 50% while the owner is offline. **Near rule:** travel + 5 min. **Joins:** 6 per customer per rolling 24 h; 5-min cooldown before re-joining the same salon. **Misses:** warning at 2; auto-block window 30 days, cool-off 7 days. **Feedback:** window 72 h, prompt after 20 min, editable for 7 days, ratings shown from 5. **Devices:** 2 per owner, 1 per customer.

## 5. Core domain model

| Entity | Key fields |
|---|---|
| **User** | phone (unique), role (CUSTOMER / OWNER), displayName, language, status (ACTIVE / BLOCKED / DELETED), consentVersion, fallbackChannel (WHATSAPP / SMS / NONE), ageConfirmedAt |
| **Device** | userId, platform, pushToken, refreshTokenHash, **lastHeartbeatAt**, **lastPingAckAt**, boardMode |
| **OtpChallenge / RoleBinding** | phone, channel, codeHash, expiresAt, attempts · phoneHash, role, until |
| **AdminUser** | email, passwordHash, role (SUPER_ADMIN / AGENT) |
| **City / Zone / Area** | city: centre, radius · zone: name, enabled · area: name, nameBn, PIN, centroid, zoneId |
| **Salon** | code, ownerUserId, name, type, address, areaId, lat, lng, pinAccuracyM, pinSource (OWNER / AGENT), phone?, showPhone, privacyBoard, **womenKidsOnly**, hours, closedToday, **closedTodayReason**, chairsTotal, photos, **ownerPinHash**, **status** (DRAFT / SUBMITTED / VERIFIED / CHANGES_REQUESTED / REJECTED / **SUSPENDED** / ARCHIVED), ratingAvg, ratingCount, learnedMinutes |
| **Service** | salonId, name, durationMin, priceFrom?, queueable |
| **QueueDay** | salonId, businessDate, status (OPEN / CLOSING / CLOSED), onlineJoins, breakUntil?, activeChairs, nextTokenNo, **ownerLastPresenceAt**, **frozenSince?**, closingDeadline?, **version** |
| **Chair** | queueDayId, **number** (physical, stable), active, state (FREE / BUSY), entryId? (the occupant while BUSY) |
| **QueueEntry** | queueDayId, source (APP / WALK_IN), customerUserId?, walkInName? (purged at close), tokenNo, sortKey, **state**, **joinedAt**, trust (VERIFIED / APPROXIMATE), trustReason, noFix, joinLat/Lng? (rounded, purged after 7 days), joinDistanceM, earliestCallAt, arrivedAt?, **arrivalTrust** (VERIFIED / UNCONFIRMED / OWNER_CONFIRMED), calledAt?, chairNo? (the chair while SERVING), **graceDeadline?**, **graceRemainingSec?** (while frozen), **holdUntil?**, missedAt?, **rejoinUntil?**, **finalisedAt?**, ownerInitiatedMiss, missRecorded, rejoinCount, removalReason?, prevState / prevSortKey (for Restore and Undo), **autoCompleted**, lastNudgeAt, partySize, serviceIds, note? (purged at close), paramsSnapshot, **activeLock** (true while active; partial unique index per customer), **version** |
| **QueueEvent** | entryId?, queueDayId, type, actor, deviceId, idempotencyKey, at, payload (**IDs and non-personal values only**). Append-only |
| **Miss / JoinRestriction** | userId, entryId, salonId, at, voided · userId, reason (AUTO / ADMIN), until, liftedBy? |
| **Feedback** | entryId (unique), salonId, rating, tags, comment?, commentHidden, ratingExcluded |
| **ConfigDefinition / ConfigValue / ConfigChange** | §4.9 |
| **Notification / AuditLog / SealedRecord** | channel, template, status, cost · actor, action, field names + PII hashes · sealed: payload (encrypted), processedAt, eraseAt |

## 6. Key user flows

**6.1 Remote customer, short queue.** A customer 3 km away joins an empty barbershop in Gariahat: "#14 · next · arrive by 10:42" (12 min at 4 min/km). A walk-in arriving at 10:35 is served first. At 10:40 the customer taps **I'm here** at the door. The check passes, they're called to the free chair, and a 5-min grace starts. Start, Done, "Rate your visit".

**6.2 Owner, a 2-chair rush on the eve of Poila Baishakh.** Done on chair 1 calls #9 (a walk-in), who is Started. #10 (app) is called. The grace expires, the owner taps Start on #11 who is on the bench, and #10 becomes MISSED (BR-07). #10 arrives, taps I'm here, and the owner taps **Back in line**. #10 is placed 2 uncalled entries back. No miss is recorded, because they rejoined inside the window. A mistaken Remove of #15 is fixed with **Restore**. The owner's phone is in their pocket for 20 min. Push acknowledgements keep them present.

**6.3 Admin change.** The admin sets Global `queue.auto_call=false` and **locks** it. Every salon now resolves to false, including those with owner values. Owner values are masked, not deleted. Calls already made stay, and new calls need Call next.

## 7. Business rules and queue engine

### 7.1 The daily queue

| ID | Rule |
|---|---|
| BR-01 | **Business day and lifecycle:** a QueueDay is keyed by salon and **business date**, which runs from `queue.day_cutover` (02:00–05:00 IST, default 04:00) to the next cutover. A cutover change takes effect from the **next** business day. Hours may cross midnight. Only the owner **opens** the queue; it never auto-opens from hours, because "open" with the shutter down is the worst trust failure. Status: OPEN → CLOSING → CLOSED. While OPEN, two flags apply: onlineJoins (daily) and breakUntil. **No advance entries.** A customer's "per day" limits use a rolling 24 h window. |
| BR-02 | **Closing:** **Serve remaining** (CLOSING) takes no new entries but allows Back in line and Restore. It closes when no Waiting, Near or Serving entries remain **and** every MISSED entry is past its window or `closingDeadline` (30 min) has passed. The owner can switch to Close now at any time. **Close now**, **auto-close** (hours ended and 30 min with no owner action) and the **forced close at cutover** all behave the same: Waiting and Near → REMOVED (DAY_CLOSED) and notified; Serving → COMPLETED (`autoCompleted`, no rating); MISSED → finalised (BR-19). **Reopen** is allowed the same business day and continues the token sequence. DAY_CLOSED entries can't be restored, because those customers were told and may have left. |

### 7.2 Entry state machine

| State | Meaning | Terminal |
|---|---|:-:|
| `WAITING` | In the line, not yet Near | — |
| `NEAR` | In the line and Near (BR-13). May be **called**: it has an outstanding call (grace running, or paused while frozen) and holds **no chair** | — |
| `SERVING` | On a BUSY chair | — |
| `COMPLETED` | Service done | ✅ (Undo only) |
| `MISSED` | Called but didn't come. Rejoinable until **finalised** (BR-19) | ✅ once finalised |
| `REMOVED` | By the owner, system or admin, with a reason (including WALKED_OUT and DAY_CLOSED) | ✅ (Undo or Restore) |
| `LEFT` | The customer left (Leave, Give up, account deletion) | ✅ |

"Called" is an attribute of NEAR. A call holds **no chair**: the person takes whichever chair is free when they arrive, and outstanding calls never exceed FREE active chairs (I3). Attribute commands (I'm here, Confirm arrival, Nudge) also run under BR-03 but don't change state.

```mermaid
stateDiagram-v2
    [*] --> WAITING: join / walk-in
    [*] --> NEAR: join / walk-in [near rule met]
    WAITING --> NEAR: near rule
    NEAR --> NEAR: called / un-called
    NEAR --> SERVING: Start
    WAITING --> SERVING: Start (serve-now)
    NEAR --> MISSED: Not here / grace expired [auto-miss] / serve-now after grace
    MISSED --> NEAR: Back in line / Recall now / Undo
    SERVING --> COMPLETED: Done / close
    COMPLETED --> SERVING: Undo (10 s)
    SERVING --> NEAR: Return to line / Undo Start
    SERVING --> REMOVED: Walked out
    WAITING --> LEFT: Leave
    NEAR --> LEFT: Leave
    MISSED --> LEFT: Give up
    WAITING --> REMOVED: Remove / close / admin
    NEAR --> REMOVED: Remove / close / admin
    MISSED --> REMOVED: Remove / admin
    REMOVED --> NEAR: Restore / Undo
    MISSED --> [*]: finalised (window end / close)
```

**Transitions.** All run under BR-03. Anything not listed is rejected with `INVALID_TRANSITION`.

| # | From → To | Trigger · actor | Guards | Effects |
|---|---|---|---|---|
| T1 | ∅ → WAITING/NEAR | Join · customer | BR-17, BR-18 | Token assigned; placed at the back; trust set; `earliestCallAt` |
| T2 | ∅ → WAITING/NEAR | Walk-in · owner | OPEN | Arrived (callable at once) |
| T3 | WAITING → NEAR | Near rule · system | BR-13 | Near alert (once) |
| T4 | NEAR → NEAR (called) | fillChairs · system; Call next · owner | FREE active chairs outnumber outstanding calls (Call next: else "No chair is free"); not frozen or on Break; next callable (BR-06) | `calledAt`; `graceDeadline`; turn alert (no chair number). **No chair is bound** |
| T5 | NEAR (called) → NEAR (uncalled) | Call withdrawn · system | A serve-now within grace leaves fewer FREE chairs than calls (most recently called, BR-07); chairs reduced (BR-04); Undo (BR-12) | Call cleared; grace cleared; **correction** "You're next — we'll call you when a chair is free"; keeps its place; no miss |
| T6 | NEAR (called) → SERVING | Start · owner | A FREE active chair, else "All chairs busy" | Takes the **lowest-numbered FREE chair** (or the owner's pick): FREE → BUSY; call cleared |
| T7 | WAITING/NEAR (uncalled) → SERVING | Start (serve-now) · owner | A FREE active chair, else "All chairs busy" | Lowest FREE chair (or the owner's pick) → BUSY; logged as SERVE_NOW; if FREE chairs now fall below calls, BR-07 applies (T11 or T5) |
| T8 | SERVING → COMPLETED | Done · owner | — | Chair FREE → fillChairs; rating prompt |
| T9 | SERVING → NEAR | Return to line · owner | — | Head of the line, arrived, **hold 60 s**; chair FREE → fillChairs |
| T10 | SERVING → REMOVED | Walked out · owner | — | No rating; excluded from learning; fillChairs |
| T11 | NEAR (called) → MISSED | Not here · owner; grace expiry · system (auto-miss on **and** owner present ≤ 2 min); serve-now after grace leaves fewer FREE chairs than calls (oldest expired call, BR-07) | — | `missedAt`, `rejoinUntil`; `ownerInitiatedMiss` if within min(2, grace/2) min of the call; call released → fillChairs |
| T12 | MISSED → NEAR | Back in line · owner | Not finalised; `rejoinCount` < 1; not CLOSED | Inserted per BR-10; arrived (owner-confirmed); **no miss** |
| T13 | MISSED → NEAR | Recall now · owner | Same business day; not CLOSED | Head of the line, arrived; called when a chair is FREE **and** auto-call is on (else at Call next). Before finalisation: no miss. After: the miss stands |
| T14 | WAITING/NEAR → LEFT | Leave · customer; account deletion | — | If called: call released → fillChairs; "late cancel" logged |
| T15 | MISSED → LEFT | Give up · customer | — | Finalised; miss per BR-19 |
| T16 | WAITING/NEAR/MISSED → REMOVED | Remove · owner; close · system; admin | — | If called: call released → fillChairs |
| T17 | SERVING → COMPLETED (auto) | Close · system | — | `autoCompleted`; no rating; excluded from learning |
| T18 | COMPLETED → SERVING | **Undo Done** · owner (any device, 10 s) | Latest only; BR-12 chair guard | Back on its own chair if still FREE, else the lowest FREE chair; anyone the Done auto-called is un-called (T5, correction); rating prompt cancelled |
| T19 | SERVING → NEAR / WAITING | **Undo Start** · owner | 10 s; latest only | If it was called: back to called (no chair) with the **remaining** grace; the chair is FREE again. If serve-now: back to its `prevSortKey`; an expired victim (T11) gets its call back; an un-called victim (T5) is re-called by fillChairs if it's first callable |
| T20 | MISSED → NEAR (called) | **Undo Not here** · owner | 10 s; latest only; BR-12 chair guard | Back to called (no chair); grace resumes with the remaining time; the person auto-called meanwhile is un-called (T5, correction) if still only called; `ownerInitiatedMiss` cleared |
| T21 | REMOVED → prevState | **Undo Remove** · owner | 10 s; latest only; not DAY_CLOSED | Original `sortKey`; the call is restored only if a FREE chair is still unclaimed, otherwise uncalled at that place; **correction** |
| T22 | REMOVED → NEAR | **Restore** · owner | Same business day; not CLOSED; reason not DAY_CLOSED or WALKED_OUT; customer has no other active entry | Original `sortKey`, uncalled, previous arrival state kept; **correction** "You're back in line" |

**Adversarial scenarios.** S-numbers are the round-2 critic's scenarios, merged here.

| # | Scenario | Resolution |
|---|---|---|
| A1 | Two chairs finish together, on two devices | Serialised. "Next callable" excludes called entries, so #9 and #10 are both called. Neither holds a chair: whoever arrives first is Started on the lowest free chair. |
| A2 | Done on the same chair from two devices | The second is a stale version: "Already done". |
| A3 | Remote joiner, empty salon, 3 km away | Not callable until `joinedAt` + 12 min or a confirmed arrival. Walk-ins are served meanwhile, and the customer sees "Arrive by". |
| A4 (S15) | Grace has expired; the owner Starts the person on the bench, leaving fewer free chairs than calls | The expired called entry becomes **MISSED** (T11). No recycling. Within grace instead: the **most recently called** entry is un-called (T5) with a correction and keeps its place. Customers are never sent a chair number. |
| A5 (S8) | Recall now with every chair busy, or with auto-call off | Placed at the head. Called when a chair is free (FREE chairs outnumber calls), or at Call next if auto-call is off. |
| A6 | Undo Done after the auto-called #B has Started | Rejected: "Can't undo: #B is in the chair". Nobody is double-seated. |
| A7 | Undo Done while the auto-called #B is only called (not Started) | B is un-called with a correction (T5); A is back on its chair, or the lowest free chair (T18). |
| A8 (S18) | Leave while being called, even during a Break | Serialised. The chair frees, the next call waits for the break to end, and a "late cancel" is logged. Pushes go out after commit. |
| A9 | Not here 30 s after the call | MISSED with `ownerInitiatedMiss`: never counted. |
| A10 (S5, S6) | Owner's phone in their pocket or screen off for 20 min | Push acknowledgements keep presence; **no freeze**. |
| A11 | Owner phone actually dead | Silent 5 min → calls and grace freeze, with grace **backdated** to the last presence. Auto-miss can't fire. After 10 min, remote joins are blocked and the card says "Salon not responding". |
| A12 (S11) | Eid eve with service past midnight; or the cutover arrives with #30 Serving | The day runs to the 04:00 cutover. At the forced close, #30 is auto-completed with no rating (BR-02). |
| A13 | Close now with app customers on their way | The confirmation names them. They become REMOVED (DAY_CLOSED) and notified. MISSED entries are finalised with no miss. |
| A14 (S4) | Location-denied join, then "I'm here" tapped from home | The join is APPROXIMATE with no fix (≤ 2 per salon). I'm here fails the 300 m check, so the arrival is UNCONFIRMED and the entry is not callable until the owner confirms. |
| A15 | Indoor join in a Zone C lane, accuracy 900 m | APPROXIMATE (not refused unless `distance − accuracy > radius`). Called after a verified I'm here or the owner's confirmation. |
| A16 (S1) | 3 chairs: #3 BUSY, one person called, #1 and #2 FREE; owner sets 2 chairs, then 1 | **2 chairs:** chair 2 (the highest FREE) is switched off; 1 call ≤ 1 free chair, so there's no correction. **1 chair:** chair 1 is switched off and the call is withdrawn (T5) with a correction. A BUSY chair is never switched off, and chair 3 keeps its physical number. |
| A17 (S2) | Party of 3 at a 2-chair salon | One entry and one call; served one after another on one chair. ETA counts 3× the duration. The other free chair calls the next entry. |
| A18 | Break starts while #14 is called | Call kept, grace paused, "Break till 2:30, you're next". |
| A19 (S3) | A verified joiner's Arrive-by passes while they're still 3 km away | Called with grace. If they don't come, Not here → MISSED. A rejoin inside the window records **no miss**. |
| A20 (S7) | Customer's phone dies after joining | The fallback (if opted in) also fails. They're MISSED, then arrive, and the owner taps Back in line (owner-confirmed arrival). No miss is recorded. |
| A21 (S9) | Back in line while online joins are off, or on Break | Allowed. On Break, the call waits until the break ends. |
| A22 (S10) | A mistaken Remove of a Waiting entry | Within 10 s: Undo (T21). Later: **Restore** from "Done & removed today" (T22). |
| A23 (S12) | Admin locks Global `auto_call=false` while a salon's owner value is true | Owner values are **masked** at read time. Existing calls stay. |
| A24 (S13) | Admin suspends a salon with 6 in line | The salon is hidden and joins are blocked. The owner keeps serving the current queue to close. Customers aren't notified unless the admin force-closes. |
| A25 (S14) | One customer joins salons A and B within 50 ms | The per-customer lock plus the unique index mean the second join fails: "You're already in line at A". |
| A26 (S16) | Admin moves the cutover from 04:00 to 02:00 at 03:00 | Takes effect from the next business day. No forced close. |
| A27 (S17) | Customer deletes their account while Waiting | The entry becomes LEFT (T14), then the account is deleted. |
| A28 | MISSED, nobody acts, and the rejoin window ends | The sweeper finalises it and records the miss (unless owner-initiated). |
| A29 | Return to line | The 60 s hold stops the same person being re-called at once, so the owner can Start the right person. |
| A30 | Two people called for two free chairs; the second-called arrives first | They're Started on chair 1 (the lowest free chair). The first-called takes chair 2 when they arrive. Nobody gets a chair-change message. |

### 7.3 Engine rules

| ID | Rule |
|---|---|
| BR-03 | **Serialisation, invariants, timers.** **Locks:** every command on a QueueDay (customer, owner, sweeper, admin) runs in one transaction holding the **QueueDay row lock**. Joins first lock the **customer's User row** (fixed order: User, then QueueDay), and a **partial unique index** on `customerUserId WHERE activeLock` backs I5. **Commit cycle:** apply the change → fillChairs → near rule → **check invariants** → bump the version → commit → publish events and pushes. Commands are idempotent (key + `version`). **Timers:** every deadline (`earliestCallAt`, `graceDeadline`, `holdUntil`, `rejoinUntil`, `breakUntil`, `closingDeadline`, presence, feedback prompt, auto-close, cutover, purges) is a **DB column**. One leader-elected sweeper (Postgres advisory lock) issues idempotent commands for due rows every 5 s. That survives restarts and multiple instances. **Invariants:** **I1** SERVING ⇔ exactly one BUSY chair. **I2** a call never binds a chair: called entries hold no chair, and only SERVING entries have a chair number. **I3** BUSY + called ≤ active chairs (outstanding calls ≤ FREE active chairs). **I4** no calls on Break or while frozen. **I5** ≤ 1 active entry per customer. **I6** tokens are unique and immutable. **I7 (liveness)** after commit, with auto-call on and not frozen or on Break, no FREE chair beyond the outstanding calls coexists with an uncalled callable line entry. **I8 (fairness)** every call goes to the lowest-`sortKey` uncalled callable entry at that moment. I1–I8 are enforced in `canTransition` and covered by property tests (vitest + fast-check) over random sequences, including duplicates, concurrent Dones, timer races and restarts. |
| BR-04 | **Chairs** have **stable physical numbers** 1…chairsTotal. `activeChairs` is a count. **Reducing chairs** deactivates FREE chairs only (highest number first), never BUSY ones. If outstanding calls then exceed FREE chairs, the most recently called are un-called (T5, correction). **Adding** activates the lowest inactive numbers and runs fillChairs. There's always at least 1 while OPEN ("nobody cutting" is a Break). Stations (for example a facial bed) count as chairs. *Why one shared queue:* the 1–3 chair assumption; customers mostly take the next free barber [S9]; and per-barber lanes need staff identities. |
| BR-05 | **Tokens and line:** tokens start at 1 per QueueDay, are shared by app and walk-ins, and **never change**. The **line** is WAITING + NEAR ordered by `sortKey`; inserts use fractional ranks. **Position** = 1 + entries ahead. Public views show "N in line (M people)", where M counts party members. |
| BR-06 | **fillChairs:** runs after every command and sweeper tick. While FREE active chairs outnumber outstanding calls, there's no freeze or break, and auto-call is on, it **calls the next callable entry** in line order (I8): the lowest `sortKey`, uncalled, not held, and **callable**. A call holds no chair (I2). **Call next** (auto-call off) needs a FREE chair not already spoken for by a call, else "No chair is free". **Callable** means a walk-in; or arrival VERIFIED or OWNER_CONFIRMED; or (trust VERIFIED **and** now ≥ `earliestCallAt`). **Travel:** `earliestCallAt` = `joinedAt` + min(60, 4 min × km). APPROXIMATE entries are callable only after a confirmed arrival. A WAITING pick moves to NEAR first (T3). Entries that aren't callable keep their place. |
| BR-07 | **Start** (called, T6, or serve-now, T7) takes a FREE active chair: by default the **lowest-numbered free chair**, or a free chair the owner picks. Chairs keep their physical numbers, and the board shows who is in which BUSY chair. With none FREE: "All chairs busy". **Serve-now when the called person hasn't arrived:** if starting someone uncalled leaves fewer FREE chairs than outstanding calls, then if a called entry's **grace has expired**, the oldest such goes **MISSED** (T11); otherwise the **most recently called** entry is **un-called** (T5): it keeps its place, no miss is recorded, and it gets the correction "You're next — we'll call you when a chair is free". This preserves I8 and avoids "recycling" an absent customer. *Why no reservations (D-40):* the owner's rule is that a chair isn't kept for anyone; whichever chair is empty first takes the next person. |
| BR-08 | **Leaving a chair:** Done (T8), Return to line (T9, 60 s hold so the same person isn't re-called), Walked out (T10). Only Done feeds learning and ratings. |
| BR-09 | **Grace:** counted from the call, using `paramsSnapshot`. **Frozen** (with the remaining seconds saved) during Break or owner-offline, and **backdated** to the last presence. The owner can tap Not here at any time; one within min(2 min, grace/2) is **owner-initiated** and never counts as a miss. On expiry: auto-miss (off by default) fires only if the owner was present within 2 min; otherwise the row turns red until the owner acts. |
| BR-10 | **Rejoin and recall:** **Back in line** (once, before finalisation) inserts the entry with **K = `rejoin_after` uncalled entries** ahead, or at the back. It's always NEAR and owner-confirmed. **Recall** places it at the head (T13). *K = 2* is fair to both the late customer and the people who came on time (adapted from Okidoc BR-06a). |
| BR-11 | **One active entry:** active = WAITING, NEAR, SERVING, or MISSED before finalisation (`activeLock`). Leave, Give up and finalisation release it. A Leave after being called is a **late cancel** (a metric with a backlog trigger). |
| BR-12 | **Undo and Restore.** **Undo:** 10 s, any owner device, only Start, Done, Not here or Remove (T18–T21), and only the **latest** undoable transition of the business day: an older one is refused even if its own entry is unchanged, and after an Undo nothing older becomes undoable. **Chair guard:** Undo of **Done** or **Not here** is allowed only while everyone that action auto-called is still **only called** (not Started); they're then un-called (T5, correction). If one has Started, Undo is refused with "Can't undo: #N is in the chair". Undo Done puts the entry back on its own chair if still FREE, else the lowest FREE chair. Undo Remove restores the call only if a FREE chair is still unclaimed. **Restore (T22):** reverses a Remove (except DAY_CLOSED and WALKED_OUT) at any time the same business day. Restore isn't used for MISSED entries, which use Back in line or Recall. |
| BR-13 | **Near rule:** an entry becomes NEAR when **entries ahead < `activeChairs`**, or when the ETA lower bound ≤ max(`near_minutes`, travel + 5). It's sticky (never reverts) and alerted once. Config changes apply live, but only move entries into Near. |
| BR-14 | **Party size:** one entry and one token for up to `party_size_max` people, **served one after another on one chair**. It counts as 1 entry for position and the limit, and partySize × duration for the ETA. |

### 7.4 Wait estimate and presence

| ID | Rule |
|---|---|
| BR-15 | **ETA:** `work` = Σ over line entries **ahead** (partySize × d) + Σ over **called entries ahead** (partySize × d) + Σ over serving entries max(1, partySize × d − elapsed). `eta` = work ÷ activeChairs + any remaining break. **Unconfirmed APPROXIMATE entries ahead** are left out of the point estimate, but each adds one service to the upper bound. **Range:** [0.8 eta, 1.3 eta + 3], rounded to 5. My queue shows the **later** of this and Arrive-by. **d:** chosen services, else the learned value, else the type default. Barbershop: haircut 20, shave 15, both 35, kids 15, default 20. Parlour: threading 10, haircut 35, waxing 25, clean-up 30, facial 50, mehendi 30, default 25. Unisex 25. These are estimates [S5–S7] to validate. **Learning** excludes auto-completed, undone, returned, walked-out and offline-spanning services. **Accuracy** is measured at the midpoint, plus the % of entries starting inside the range. |
| BR-16 | **Owner presence, freezes, alerts.** **Presence:** any authenticated owner request, a **60 s foreground heartbeat**, or a **push-ping acknowledgement**. After 3 min of silence the server sends a high-priority FCM data ping, and the app acks over HTTPS even when backgrounded. **Offline:** no presence for 5 min → calls and grace freeze (grace backdated) and customers see "Salon not responding". After **10 min**, new remote joins are blocked. Board mode keeps the counter tablet foregrounded. **Break** freezes the same way. **Stale:** OPEN, a non-empty line and 25 min with no owner action → customer banner and owner reminder. **Turn fallback:** `notify.turn_fallback` sets the allowed channels. The customer's choice (WhatsApp / SMS / None) applies if allowed; otherwise there's no fallback. A push counts as **acknowledged** when the notification is opened or the app is foregrounded on My queue. |

### 7.5 Joining and abuse

| ID | Rule |
|---|---|
| BR-17 | **Join guards:** the salon is VERIFIED (when the flag is on), not SUSPENDED, its type and zone are enabled, **the admin key AND the daily toggle allow online joins**, and the owner has been present within the last 10 min. The queue is OPEN; joins during a break are allowed. The line is under `max_per_chair × activeChairs`. The join is before the last-join cut-off and the estimated start is before closing. The customer has no active entry and no restriction. Notifications are on or acknowledged. Services are queueable. Limits: 6 joins per rolling 24 h, and a 5-min cooldown before re-joining the same salon. |
| BR-18 | **Location trust.** **At join:** take a fix ≤ 2 min old. **Refuse** only if `distance − accuracy > join_radius_km`. **VERIFIED:** accuracy ≤ 500 m, no mock flag, and within the radius. **APPROXIMATE:** poor or coarse accuracy, a mock flag, or **no fix** (denied or timed out). A salon may hold at most **2 unconfirmed no-fix entries** at a time; that closes the "deny location to dodge the radius" bypass. **At "I'm here":** take a fresh fix. Within 300 m + accuracy (accuracy capped at 300 m) and no mock flag → arrival **VERIFIED**. Otherwise **UNCONFIRMED**: the row shows "I'm here (unconfirmed)" and the entry becomes callable only when the owner taps **Confirm arrival**, Start or Back in line. **Limits of this check:** rooted spoofers can fake both fixes. Unconfirmed entries can't be called and so can't cause a miss, but they do take a place in line. Hence the cap, the owner's confirmation, and a Play Integrity check in the backlog. |
| BR-19 | **Miss finalisation and count.** **When finalised:** a MISSED entry is finalised at the **earliest** of (1) `rejoinUntil` = `missedAt` + rejoin window (sweeper), (2) Give up, or (3) any close. **Is a miss recorded?** At (1): yes. At (2): yes, if more than 5 min after `missedAt`. At (3): **no**. Never if `ownerInitiatedMiss`, if the entry rejoined or was recalled before finalisation, or if voided by an admin. Recall after finalisation keeps the miss. With a rejoin window of 0, finalisation is immediate at Not here. **Who sees the count (30-day):** the customer, owners as a **count-only** badge across QCut (L3), and admins. A warning shows at 2. **Auto-block** (`abuse.auto_block.enabled`, **off**): `miss_limit` in 30 days → 7-day remote-join cool-off; walk-ins are still allowed, and an admin can lift it. **Trigger:** app missed rate > 15% for 4 weeks. |

### 7.6 Salons, feedback, privacy, config

| ID | Rule |
|---|---|
| BR-20 | **Verification and suspension.** **Listing:** a salon is listed only when VERIFIED. Before that, walk-in queues still work. **Checklist:** the shop-front photo shows the name; the pin is on-site (≤ 50 m, by the owner or an agent); the type is plausible; it's not a duplicate (pin < 30 m **and** a similar name). Street View isn't used. **Turnaround:** a 48 h target, with one ops person for 500 salons. Claims go through support → agent check → transfer. **SUSPENDED:** hidden from Explore, no new joins, today's queue runs to close, and customers are notified only if the admin force-closes. |
| BR-21 | **Feedback:** only the account holder of a COMPLETED, non-auto-completed app entry, within 72 h, once. The average excludes excluded ratings. Hiding a comment keeps its rating. On deletion, the comment is deleted and the rating anonymised. |
| BR-22 | **Privacy and personal data in logs:** (1) owners never see customer phone numbers and reach customers only through Nudge. (2) Public views never show names. (3) The **privacy board** (default on for female salons) shows token and initial; services and notes appear on tap. (4) **No gender gating** (L8): there's the label, Remove, and the phone hidden by default. (5) **Walk-in names** are optional, entered by the salon and purged at business-day close; there's no walk-in phone. (6) **QueueEvent payloads and AuditLog hold IDs and hashes only.** Names, notes and locations live only in purgeable columns and the sealed log (ADM-09). |
| BR-23 | **Retention:** per §10.2 and ADM-09. |
| BR-24 | **Config resolution** (per key, first match wins): 1. Global admin **locked** (masks all salon values at read time; they're kept, not deleted). 2. Salon admin locked. 3. Salon **owner** value (only for `ownerEditable` keys, within min/max; for lower-only keys it's clamped to ≤ the effective admin value, and the owner is notified if clamped). 4. Salon admin. 5. Global admin. 6. Code default. **Timing:** keys marked "next day" take effect from the next business day; others apply live. Customer promises (grace, K, window) are snapshotted on the entry. **Test vectors:** (a) Global `auto_call=false` locked, owner true → false. (b) Global `max_per_chair` 10, owner 8, then Global changed to 6 → 6, and the owner is notified. (c) Salon admin `grace=8` locked, owner tries 3 → rejected with "Set by QCut". |

## 8. Notifications (NTF)

**Push** (FCM/APNs) is primary. Near and Turn alerts are high priority. **WhatsApp** (authentication and utility templates, in Bengali, English and Hindi) and **SMS** (DLT, English) are used only for OTP and the turn fallback. **Silent data pings** check owner presence. Every paid message is metered.

| Trigger | To | Channel | Can opt out |
|---|---|---|:-:|
| OTP | All | WhatsApp › SMS | No |
| Joined / Near / Your turn | Customer | Push; Turn also uses the fallback (BR-16) | Fallback only |
| Correction (call withdrawn, restored, undo) | Customer | Push | No |
| Nudge, Missed, Welcome back, Removed, Day closed, Break | Customer | Push | No |
| I'm here (unconfirmed) | Owner | Push + board badge | No |
| Presence ping | Owner devices | Silent FCM data | No |
| Rate your visit | Customer | Push | Yes |
| Miss warning; cool-off (if on) | Customer | Push | No |
| Stale queue, open after hours | Owner | Push | Yes |
| Verification, suspension | Owner | Push, SMS | No |

**Copy (bn, en, hi).** **Your turn** never names a chair: "It's your turn — please come in", with the grace countdown. The WhatsApp/SMS turn fallback has no chair number either; that **changed the SMS DLT template text**, so it must be registered with the new text before launch (M5). **Call withdrawn** (`CALL_WITHDRAWN`): "You're next — we'll call you when a chair is free".

**Delivery on budget Android:** on the first join we explain the notification permission and battery-saver settings for common OEMs. **Cost:** a WhatsApp fallback is about ₹0.12–0.15 + GST; English SMS is about ₹0.13–0.25 per segment (vendor quotes).

## 9. Non-functional requirements (NFR)

| ID | Requirement |
|---|---|
| NFR-01 | **Real-time:** queue changes reach devices in under 2 s (p95). Clients poll every 15 s without the socket and re-sync on reconnect. |
| NFR-02 | **Availability:** 99.5%. **Zero-downtime rolling deploys.** No maintenance window, because salons open as early as 5 AM and cutovers run from 02:00 to 05:00. |
| NFR-03 | **Performance:** reads under 300 ms at p95. The list loads in under 1.5 s on 3G. Cold start under 3 s on a 2 GB phone. APK under 30 MB, including the Bengali and Devanagari font subsets. |
| NFR-04 | **Data use:** My queue under 100 KB per 10 min. WebP thumbnails under 40 KB. Heartbeat under 1 KB. |
| NFR-05 | **Consistency:** per BR-03. No offline writes. Caches show their age. |
| NFR-06 | **Devices:** Android 8+, iOS 15+, phone and tablet, both orientations. The latest 2 versions of Chrome, Edge and Firefox for admin. |
| NFR-07 | **Accessibility:** WCAG 2.1 AA using the §12 pairs, with a **CI contrast test**. Dynamic text and screen-reader labels. Status is shown by icon + text + colour. |
| NFR-08 | **Localisation:** Bengali, English and Hindi (§1.6). Indian formats. Times and dates in the user's language: Bengali digits in Bengali, Latin digits in Hindi (D-41); counts and tokens stay Western. Proper singular / plural forms. |
| NFR-09 | **Security:** hashed and rate-limited OTP; JWT valid for 15 min, with rotating refresh tokens; TLS 1.2+; personal data encrypted at rest; role (RBAC) and config checks on every call; rate-limited admin password sign-in; least-privilege `AGENT` role; OWASP MASVS and ASVS L2. **No keys in the repo.** |
| NFR-10 | **Scale (Kolkata):** designed for 500 salons, 50,000 customers and 10,000 entries a day. **Load-tested at 10× the average hourly rate** (the Durga Puja run-up), with the sweeper and 2 API instances. Year 1: 10,000 salons without a redesign. |
| NFR-11 | **Operations:** logs, metrics, Sentry. Alerts on sweeper lag, socket lag, push and ping failures, OTP delivery and spend. Point-in-time recovery (RPO 15 min, RTO 4 h). **Data hosted in India.** Server IST time is authoritative. |

## 10. Compliance and legal

*Not legal advice; "verify" means counsel needs to confirm.*

### 10.1 Obligations

| Area | Obligation | QCut response |
|---|---|---|
| DPDP timeline and rights | **Timeline:** Rules notified Nov 2025. Rules 3, 5–16, 22 and 23 (including Rule 8) apply from **13 May 2027** [S21, S22, S24]. **Rights:** notice, consent, withdrawal, access, correction, erasure, nomination. **Grievances:** answered within 90 days (Rule 14(3); verify) | Comply from launch. Notice in the user's language; versioned consent; a named grievance officer (required; owner to supply, OS-2) |
| Breach | Notify the Board and users without delay, with a detailed report within 72 h (Rule 7) | Incident runbook |
| Children | Under-18s need verifiable parental consent | **18+ only** (L7); minors come as party members. Teenagers who go alone are an accepted risk; counsel review stays open (Q6) |
| Walk-in names | Entered by the owner about a third party | Optional, with a counter notice, and no phone number. The salon/QCut role split is uncertain: because QCut designs the processing, **joint fiduciary is plausible** under s.2(i) (Q6) |
| **Rule 8(3)** | Keep personal data processed, including through a processor, **plus traffic data and logs, for at least one year** for the Seventh Schedule purposes (State use in the national interest or under law; assessments for significant data fiduciaries). Then erase, unless another law requires longer [S22]. Commentators note the tension with storage limitation in s.8(7) [S23] | Short **live** retention (§10.2) plus the **sealed compliance log (ADM-09)**, live before 13 May 2027 |
| TRAI DLT | **Registration:** Principal Entity, header and templates that match exactly; OTP sent as transactional or service-implicit [S25–S27]; operators append -P/-S/-T/-G [S28]. **Links:** whitelisting of URL, APK and OTT links mandatory since **1 Oct 2024** [S43] | Header such as `QCUTIN`. **No links in templates.** Template text comes from code and is read-only in the admin |
| WhatsApp | **Billing:** India-billed businesses must move every messaging account to **INR by 31 Dec 2026**, and Meta stops delivering non-INR accounts' messages from 1 Jan 2027. **Pricing:** utility messages sent in reply move from free to charged on 1 Oct 2026 [S13]. **Opt-in:** needed for utility messages | WABA created in India on INR billing (M4). Opt-in collected in AUTH-03. Fallback costs metered |
| Google Maps | **Pricing:** India pricing needs India billing and mostly-India usage [S16]. **Caching:** geocoded and Places lat/lng may be kept for at most 30 days [S18] | No Places or Geocoding in v1 (MAP-02). On-site device pins (Q5) |
| Google Play | **Location:** precise-location declaration mandatory from **27 Jan 2027** [S19]. **Disclosure:** Data safety form. **Deletion:** in the app and on the web [S20]. **Testing:** a **personal** account created after 13 Nov 2023 needs a closed test with **12 testers for 14 consecutive days** before production [S44] | **Organisation account** with D-U-N-S (L11), so the 12-tester rule doesn't apply; a closed test is still run (M3, M7). Data safety form matches §10.2, including retained data |
| Apple; reviews | **Apple:** in-app deletion; location purpose strings. **Reviews:** moderation obligations apply to public user-generated content | No tracking. No public reviews in v1 |

### 10.2 Retention schedule

| Data | Live store | Sealed log (ADM-09) |
|---|---|---|
| Account (phone, display name, consent) | Until deletion; phone hash kept 30 days for the role binding | 1 year from each processing |
| Sessions, device tokens, heartbeats | Until revoked or 90 days idle; heartbeats 7 days | 1 year |
| OTP challenges | 24 h | Send log 1 year |
| Queue entries and events (IDs only) | 12 months, then anonymised | 1 year |
| Walk-in name; entry note | Until business-day close | 1 year (scope: Q6) |
| Join location | Rounded to about 100 m; 7 days (only the distance is kept) | 1 year |
| Misses, restrictions | 90 days | 1 year |
| Feedback | Comment until deletion; rating anonymised | 1 year |
| Salon profile and photos | While active; **30 days** after archive | 1 year |
| Notifications | 90 days | 1 year |
| Admin audit log (field names + hashes) | 3 years | — |

## 11. Proposed technical architecture

### 11.1 Stack

| Layer | Choice |
|---|---|
| Mobile | **Bare React Native (CLI, TypeScript, no Expo)**, React Navigation, TanStack Query, Zustand, Socket.IO client, `react-native-maps` (Google), `react-native-keychain`, FCM/APNs (including data-ping handling), Bengali and Devanagari font subsets |
| Web | **Next.js 15** (React 19, Tailwind 4): admin portal (`SUPER_ADMIN`, `AGENT`) plus static legal pages |
| API | **Node.js 22, NestJS 11**, REST + OpenAPI, **Socket.IO** (Redis adapter in production). Guards for role and config (`FEATURE_OFF`) |
| Data | **PostgreSQL via Prisma 6.** QueueDay and User row locks give serialisation without needing Redis for correctness. The partial unique index enforces one active entry. Geo is a bounding box plus haversine in plain SQL. **No extensions needed**, so it works with Okidoc's embedded dev PostgreSQL |
| Timers | **Deadline columns** plus one **leader-elected sweeper** (Postgres advisory lock) that issues idempotent commands. Restart-safe and multi-instance-safe. BullMQ later if needed |
| Shared | **`packages/shared`** (zod, **vitest + fast-check**): `canTransition` with I1–I8, fillChairs, near rule, ETA, join guards and trust, miss finalisation, config resolver and catalogue, business-day helpers, i18n (bn, en, hi) |
| Files / messaging | S3-compatible storage in India. SMS (DLT) and WhatsApp through one provider (for example MSG91 or Gupshup) behind an adapter that logs to the console in dev |
| Compliance log | Separate encrypted append-only store, with a key held by 2 roles and every read audited (ADM-09) |
| Source control | Internal Azure DevOps (`*.amat.com`) only. **Never push to GitHub, GitLab or Bitbucket.** |

### 11.2 Layout and sockets

`qcut/` contains `apps/{mobile, web, api}`, `packages/shared`, `docs/` and `infra/`.

Socket rooms: `salon:<id>:owner` carries the full board. `salon:<id>:public` carries counts and the wait. `entry:<id>` carries one customer's state. Owner presence never depends on the socket (BR-16).

### 11.3 Google Maps setup checklist (Product Owner supplies the key)

A GCP project with an **India billing account** (needs the legal entity, M1). Enable Maps SDK for Android, Maps SDK for iOS and the Maps JavaScript API (admin only). Create **3 keys**: Android (package + SHA-1), iOS (bundle ID), admin web (HTTP referrer). Restrict each one to its API. Set daily quotas and budget alerts at 50%, 80% and 100%. Hand the keys over through CI secrets or env (`GOOGLE_MAPS_ANDROID_KEY`, `_IOS_KEY`, `_WEB_KEY`). **Never put them in the repo or this document.**

## 12. Design system notes

**Keep Okidoc's palette** (`Okidoc/apps/mobile/src/lib/theme.ts`, `apps/web/src/app/globals.css`):

| Tokens | Values | Use |
|---|---|---|
| navy950 / 900 / 800 / 700 | `#071D29` `#0B2A3A` `#0E3B4A` `#134B5C` | Welcome, splash, headers, board header |
| teal / tealDark / **tealDeep** / tealSoft | `#14B8A6` `#0D9488` **`#0A766C`** `#E6F7F4` | See the contrast rules |
| emerald, mint, bg, white, text, muted, border | `#10B981` `#F3FAF9` `#F2F7F7` `#FFFFFF` `#0F172A` `#64748B` `#E2E8F0` | Surfaces and text |
| ok / warn / bad / info | `#16A34A` `#D97706` `#DC2626` `#0284C7` | Status icons and borders |

**Contrast (AA), all pairs in the CI test:** **Primary buttons:** solid **tealDeep with white text** (5.5:1). White on teal (2.49:1) and on the teal-to-emerald gradient aren't used. **Teal:** icons, focus rings and chip borders. Text on teal is `#0F172A` (7.2:1). **Chip text tones:** warn `#92400E` on `#FEF3C7` (6.4:1), info `#075985` on `#E0F2FE` (6.6:1), bad `#991B1B` on `#FEE2E2` (6.8:1), ok `#166534` on `#DCFCE7` (6.5:1), and **muted `#475569` on white or bg** (≥ 7:1). `#64748B` isn't used for small text.

| State | Chip | Icon |
|---|---|---|
| Waiting | info | hourglass |
| Near | warn ("head over now") | walking person |
| Your turn | tealDeep, white text | bell |
| Serving | tealDeep outline | scissors |
| Completed | ok | check |
| Missed | bad | clock-x |
| Removed / Left | muted on white | minus |

**Logo:** the purple → magenta scissor-Q wordmark (`#7B2FF7` → `#E91E8C`) is **only the brand mark**: splash, welcome, app icon, admin top bar and store art. Purple and pink never appear in the UI. **On white** both ends pass (5.85:1 and 4.18:1). **On navy950** the purple end is **2.95:1**, below the 3:1 graphics minimum, so an **on-dark variant** (light outline, white "Cut") is a **launch dependency**. **App icon:** the Q on white, unless the on-dark variant reads well at 48 px (Q3).

**Type and components:** **Fonts:** Inter + Noto Sans Bengali / Devanagari. Bengali line height ≥ 1.4. Tabular token figures ≥ 56 pt. **Reused from Okidoc:** cards, pill chips, stat strips, floating pill navigation. **New:** chair cards, token disc, Undo snackbar, the "Done & removed today" drawer, and neutral type badges (no pink/blue gender coding).

## 13. Success metrics

*Kolkata pilot targets at 6 months; these are hypotheses to re-baseline at week 8.*

| Metric | Target | How it's measured |
|---|---|---|
| Seed salons before the customer launch; verified live by month 6 | 150 (Zone A 80, B 45, C 25); 300 | Assisted onboarding |
| Weekly active salons (queue opened on ≥ 3 days) | ≥ 60% | QueueDay |
| Registered customers; app entries a day | 25,000; ≥ 800 | — |
| **Bench time**, app vs walk-in | App ≥ 40% lower | Arrival (`arrivedAt`, from Waiting onwards) → `servingAt`. Owner Start is the fallback, flagged. **Arrival coverage** (≥ 60% of app entries) is reported alongside |
| ETA error at the midpoint; share starting inside the range | ≤ 10 min; ≥ 70% | BR-15 |
| App missed rate; late-cancel rate | ≤ 10%; ≤ 8% | BR-19, BR-11 |
| Join refusal rate; APPROXIMATE share in Zone C vs Zones A and B | ≤ 5%; ≤ 25% in Zone C (expansion trigger) | BR-18 |
| Owner-offline share of open time; stale share | ≤ 3%; ≤ 10% | BR-16 |
| Feedback response rate; D30 customer retention | ≥ 25%; ≥ 30% | — |
| Walk-outs per salon per day | Below the pre-launch baseline | Owner survey before launch and at month 3 |
| Paid messaging + Maps cost per completed app entry | ≤ ₹0.50 | Metered |
| Queue update p95; crash-free sessions | < 2 s; ≥ 99.5% | — |

## 14. Release plan

Dated plan, worked back from the hard deadlines (★). Dates are targets set on 2026-11-25. Each "after" item can't start until its dependency is done.

| # | Milestone | Target date | Depends on / notes |
|---|---|---|---|
| M0 | Build planning agreed; build starts | 2026-12-01 | This PRD (v0.5) |
| M1 | **Legal entity registered** (name: *owner to supply*, OS-1) | 2026-12-18 | Comes first (L9): every account below needs the entity's PAN, GST and address |
| M2 | GCP project on an **India billing account**; 3 restricted Maps keys (OS-4) | 2026-12-23 | After M1 (§11.3) |
| ★ | **WhatsApp INR billing deadline** | **2026-12-31** | Any WABA that exists on this date must be on INR, or delivery stops on 1 Jan 2027 [S13]. QCut creates its WABA **on INR from day one** (M4), so it's never on another currency |
| M3 | **D-U-N-S number → Play organisation account** (L11) | Request 2026-12-18 → about 2027-01-20 | After M1. D-U-N-S takes about 30 days. Organisation accounts aren't subject to the 12-tester rule [S44] |
| M4 | Meta business verification; **WABA on INR billing**; WhatsApp templates (bn, en, hi) approved | 2027-01-22 | After M1. Credentials go in OS-5 |
| M5 | **DLT**: Principal Entity registration, header, OTP and fallback templates (with the SMS Retriever hash) | 2027-01-22 | After M1. Allow 3–4 weeks |
| ★ | **Play precise-location declaration mandatory** | **2027-01-27** | The declaration (MAP-03) is filed with QCut's **first** Play submission (M7), which is after this date |
| M6 | Feature-complete build (all 40 P0); property tests for I1–I8 green | 2027-02-05 | M0 |
| M7 | Play closed test (seed owners and staff) with the precise-location declaration; grievance officer and support contacts published (OS-2, OS-3) | 2027-02-08 → 2027-02-21 | M3, M6. The privacy notice must name the grievance officer before any real data is collected |
| M8 | Seed 150 salons in Zones A–C (assisted onboarding); walk-out baseline survey | 2027-01-25 → 2027-02-26 | `AGENT` role (ADM-04). Walk-in queues work before customers arrive |
| M9 | **Production release; Kolkata soft launch** (L10) | **2027-03-01** | M4, M5, M7, M8. Before Eid al-Fitr (about 9–10 Mar) and Poila Baishakh (14 Apr) |
| M10 | ADM-09 sealed compliance log and purge jobs live | 2027-04-30 | Two weeks of buffer before the deadline below |
| ★ | **DPDP Rules 3, 5–16, 22, 23 (incl. Rule 8(3)) in force** | **2027-05-13** | [S22] |
| M11 | Month-3 review; expansion decision (Howrah, north and central KMC) | 2027-06-01 | §13 targets and the Zone C APPROXIMATE share |
| M12 | Month-6 metrics review | 2027-09-01 | §13 |
| M13 | **Puja-ready:** NFR-10 load test (10× hourly) passed | **2027-09-15** (L10) | Before Mahalaya; Durga Puja runs from Shashthi 5 Oct to Dashami 9 or 10 Oct 2027 |

### 14.1 Phase 2 backlog

| Item | Trigger |
|---|---|
| Public written reviews, owner replies, rating sort and filter | ≥ 30% of active salons with 20+ ratings, and moderation staffed |
| Auto-block on by default | App missed rate > 15% for 4 weeks |
| Refundable UPI deposit for remote joins | Missed rate still > 15% for 4 weeks after auto-block |
| Late cancels counted as misses | Late-cancel rate > 10% for 4 weeks |
| Preferred barber / per-staff lanes; Hold | > 30% of owners ask for it, or > 10% of Starts are serve-now |
| Staff accounts / counter mode | > 25% of salons have 3+ chairs, or PIN resets > 5% a month |
| Several salons per owner | ≥ 20 owner requests |
| Offline queue writes | Owner-offline share > 5% |
| Walk-in phone + SMS alerts | Walk-ins > 60% and owners ask; needs a notice and the fiduciary split settled |
| Places Autocomplete for address entry | > 20% of registrations need an address correction by ops |
| Config scopes City and Salon type; scheduled changes; dry-run | A second city |
| Howrah and the rest of north and central KMC | Zone C APPROXIMATE share ≤ 25% and the month-3 metrics met |
| Urdu UI | > 10% of support contacts in Urdu, or owner demand |
| Transliteration search; "Wait under" filter | > 1,000 salons in the city, or zero-result search > 15% |
| Favourites, ongoing position notification, share my place | D30 retention below target |
| QR poster and scan-to-join | Owner demand, or APPROXIMATE share > 25% |
| Play Integrity on joins and I'm here | Unconfirmed entries that never arrive > 30% |
| Support tooling: device list, app lock, tickets, read-only support role | > 50 contacts a week |
| In-app claim and dispute; owner blocks a customer | > 5 disputes a month; repeated owner reports |
| Salon analytics, subscriptions, featured listings | Revenue decision (Q1) |

## 15. Risks, assumptions and open questions

### 15.1 Risks

| Risk | Mitigation |
|---|---|
| Owners stop updating the queue | One-tap Done with auto-call, stale nudges, board mode, assisted onboarding |
| OEM battery savers kill pushes and pings (Xiaomi, Vivo, Oppo, Realme) | Heartbeat + ping, battery guidance, the fallback channel, owner-offline metrics; offline writes if the trigger fires |
| ETA wrong (parlour services vary) | Ranges, learning, accuracy metrics, `eta.show` |
| App no-shows | Travel buffer, arrival gating, miss badge, triggers for auto-block and deposit |
| Owners misuse "Not here" | Owner-initiated window, miss counted only at window end, admin voiding, per-salon rates (ADM-03) |
| GPS in dense lanes (Zone C) | Soft trust, owner confirmation, measured expansion trigger |
| Hard dates missed (WABA INR, Play declaration, DPDP Rule 8) | The dated plan in §14, working back from each hard date |
| Messaging or Maps cost changes | Metering, no Places or Geocoding, quotas, kill switches |
| Fake salons; women's privacy incident | On-site pin, photos, duplicate rule; no phone numbers or public names, privacy board, suspension |

### 15.2 Assumptions

**A1:** owners have a 2 GB+ Android phone and data. **A2:** most salons have 1–3 chairs with an owner-operator (to be checked in Kolkata interviews). **A3:** customers accept location and notification prompts at join. **A4:** default durations are within ±30%. **A5:** v1 has no revenue.

### 15.3 Decisions log (accepted 2026-11-25)

| # | Decision | Where it now lives |
|---|---|---|
| L1 | Admin role conversion only as an **audited support action** for mistaken sign-ups (no active entry or salon; reason and ticket required) | §2.1, ADM-05, ADM-08 audit |
| L2 | The phone's role stays **bound for 30 days** after account deletion | §2.1, AUTH-04, §10.2, `RoleBinding` (§5) |
| L3 | Owners see a **count-only**, cross-salon 30-day miss badge | BR-19, QUE-02 |
| L4 | **Soft join radius, default 6 km** (Kolkata) | §1.6, §4.9 `queue.join_radius_km`, BR-18 |
| L5 | **Owner app online-only** for queue actions; offline writes in the Phase 2 backlog | QUE-08, BR-16, §14.1 |
| L6 | **Public rating average and count**, shown from 5 ratings, on by default | FBK-02, `ratings.show_in_discovery`, BR-21 |
| L7 | **Customers 18+ only**; minors come as party members; counsel review stays open | AUTH-03, §2, §10.1, Q6 |
| L8 | **No gender gating** at women-only parlours. Instead: a "Women & kids only" label, Remove, the privacy board, and the phone hidden by default | BR-22, SAL-04 |
| L9 | **Register the legal entity first** (name: owner to supply) | §14 M1, OS-1 |
| L10 | **Soft launch early March 2027** (1 Mar); **Puja-ready by 15 Sep 2027** | §14 M9, M13 |
| L11 | **Play organisation account** (D-U-N-S) | §14 M3, §10.1 |
| L12 | A **grievance officer and support contact** are required before any real data is collected (named by the owner) | AUTH-04, §10.1, §14 M7, OS-2, OS-3 |

### 15.4 Open questions (non-blocking) and owner checklist

1. **Revenue model**, and when to switch it on.
2. Should female salons approve a first-time customer's remote join (a possible flag)?
3. **Logo assets:** the on-dark variant and the app-icon background (white or navy). The on-dark variant is a launch dependency (§12).
4. **Auto-miss default** for salons with 3+ chairs.
5. **Maps legal:** are owner device pins QCut data rather than Google Maps Content?
6. **Counsel:** the scope of Rule 8(3) for walk-in names; joint vs separate fiduciary; the 18+ self-declaration risk.
7. **Verification:** remote review in 48 h, or field visits for every Zone C salon?

**Owner to supply before launch.** Hand these over through secrets or env, **never** in this document or the repo.

| # | Item | Needed by |
|---|---|---|
| OS-1 | Legal entity name and registration documents (PAN, GST, address) | M1 (2026-12-18) |
| OS-2 | Grievance officer: name, designation, published email and postal address | M7 (2027-02-08) |
| OS-3 | Support email and WhatsApp/phone number | M7 (2027-02-08) |
| OS-4 | Google Maps API keys (Android, iOS, admin web) from the India-billed GCP project | M2 (2026-12-23) |
| OS-5 | Messaging credentials: MSG91 (or chosen provider) DLT Principal Entity ID, header and template IDs; WhatsApp WABA ID, phone number ID and access token (INR billing) | M4/M5 (2027-01-22) |

**Resolved:** one number = one role (an owner who wants a haircut elsewhere walks in or uses a separate number); the web stays admin-only; navy/teal UI with the logo as the brand mark; the pilot city is Kolkata; L1–L12 above.

## 16. Appendix

### 16.1 Screen inventory and error states

| # | Screen | Surface | IDs |
|---|---|---|---|
| 1 | Welcome, language, OTP, role and consent; static legal and deletion pages | All | AUTH-01 to AUTH-04 |
| 2 | Explore list and map; salon detail; join sheet | Customer | DSC-01 to DSC-03, CUS-01 |
| 3 | My queue (all states, I'm here, banners) | Customer | CUS-02 to CUS-05 |
| 4 | Outcome, Rate, History, Account (deletion, support, fallback channel) | Customer | CUS-06, FBK-01, AUTH-03, AUTH-04 |
| 5 | Register salon or accept an agent draft; on-site pin; hours; services; set PIN | Owner | SAL-01 to SAL-04, MAP-01 to MAP-03 |
| 6 | Queue board (chairs, up next, waiting, missed, Done & removed today), walk-in, close sheet, board mode | Owner · phone and tablet | QUE-01 to QUE-08 |
| 7 | Salon settings and privacy; Feedback; **More** (account, support, PIN reset by OTP, deletion) | Owner | SAL-04, SAL-05, FBK-02, AUTH-04 |
| 8 | Admin: dashboard, config, salons, customers, feedback, reference data, audit, compliance log | Web (`SUPER_ADMIN`) | ADM-01 to ADM-03, ADM-05 to ADM-09 |
| 9 | Agent: my drafts, create draft, on-site pin and photos | Web (`AGENT`, phone) | ADM-04 |

| Condition | Where | Behaviour |
|---|---|---|
| No network | Join, My queue | Join disabled; cached state shown with its age |
| Notifications denied | Join | Enable them, or tick "I'll keep QCut open" |
| Location denied, poor or mocked | Join | APPROXIMATE (capped at 2 no-fix per salon) |
| Clearly outside the radius | Join | "Join when you're within N km" |
| Joins stopped, or the owner not responding | Join, Explore | "Salon not taking online joins right now", with nearby salons |
| Already in a queue | Join | "You're in line at <salon>. Leave it to join here?" |
| I'm here far away | My queue | "The salon will confirm you" |
| Salon suspended | Explore, My queue | Hidden; an existing entry runs to close |
| Device offline | Board | Read-only cache and banner |
| Undo not possible | Board | "Can't undo: #N is in the chair"; an older action: not undoable (latest only) |
| No free chair | Board | Start: "All chairs busy". Call next: "No chair is free" |

### 16.2 Glossary

**Business day:** cutover to cutover (02:00–05:00). **Token / position:** the fixed number for the day / the current place in the line. **Line:** WAITING and NEAR entries, by `sortKey`. **Called:** NEAR with an outstanding call (grace running or paused). A call holds no chair; the person takes whichever chair is free when they arrive. **Callable:** can be called now (BR-06). **Arrival (VERIFIED / UNCONFIRMED / OWNER_CONFIRMED):** BR-18. **Finalised miss:** BR-19. **Presence:** heartbeat or ping acknowledgement (BR-16). **Restore:** reverses a Remove the same day. **Scope / lock:** BR-24. **DLT / DPDP:** TRAI's SMS registry / India's data protection law.

### 16.3 Sources

*Accessed Nov 2026. Vendor and market-research figures are indicative.*

- **Market and durations:** **S1** Custom Market Insights: https://www.custommarketinsights.com/press-releases/india-beauty-salon-market-size/ · **S2** Ken Research: https://www.kenresearch.com/industry-reports/india-beauty-salon-market · **S3** Business Standard (2012): https://www.business-standard.com/article/management/salons-make-the-cut-112040902010_1.html · **S4** SMERGERS 2020: https://smergers.com/industry-watch/indian-salon-industry/ · **S5** Fresha India: https://www.fresha.com/lp/en/tt/men's-haircuts/in/in-mumbai · **S6** Urban Company grooming: https://www.urbancompany.com/delhi-ncr-mens-grooming-sector-55-gurgaon · **S7** Zola bridal duration: https://www.zola.com/expert-advice/how-long-does-wedding-hair-and-makeup-usually-take
- **Competitors:** **S8** Great Clips: https://www.greatclips.com/app ; https://www.greatclips.com/faq · **S9** Great Clips service; unitQ: https://greatclips.com/customer-service ; https://unitq.com/unitq-scorecards/great · **S10** Waitwhile; Zenoti: https://waitwhile.com/blog/waitlist-app-for-barbershops/ ; https://www.zenoti.com/thecheckin/barbershop/best-barbershop-software · **S11** Baari; NumberApp; NoQue: https://play.google.com/store/apps/details?id=com.baari.app ; https://apps.apple.com/us/app/numberapp/id6759002895 ; https://play.google.com/store/apps/details?id=com.noque.app · **S12** DINGG: https://yourstory.com/2020/07/queue-management-startup-dingg-social-distancing
- **WhatsApp:** **S13** Meta, Pricing on the WhatsApp Business Platform (INR by 31 Dec 2026; utility charging from 1 Oct 2026): https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing
- **Google Maps and Play:** **S16** India pricing: https://developers.google.com/maps/billing-and-pricing/india · **S18** Geocoding and Places policies (caching): https://developers.google.com/maps/documentation/geocoding/policies · **S19** Play location: https://support.google.com/googleplay/android-developer/answer/17033915 · **S20** Play account deletion: https://support.google.com/googleplay/android-developer/answer/13327111 · **S44** Play testing for new personal accounts: https://support.google.com/googleplay/android-developer/answer/14151465
- **DPDP:** **S21** PIB: https://static.pib.gov.in/WriteReadData/specificdocs/documents/2025/nov/doc20251117695301.pdf · **S22** Bar & Bench: https://www.barandbench.com/view-point/meity-notifies-final-digital-personal-data-protection-rules-2025 · **S23** NALSAR TLF: https://techlawforum.nalsar.ac.in/privacy-with-a-footnote-data-retention-under-the-dpdp-framework/ · **S24** Khaitan ERGO: https://www.khaitanco.com/sites/default/files/2025-11/ERGO%20-%20Digital%20Personal%20%20Data%20Protection%20Rules%20-%2015%20November%202025.pdf
- **DLT and TRAI:** **S25** Zoho: https://help.zoho.com/portal/en/kb/campaigns/faqs/sms-campaigns/dlt-registration · **S26** Infobip: https://www.infobip.com/docs/essentials/asia-registration/dlt-registration · **S27** Fyno: https://fyno.io/docs/dlt-sms-templates · **S28** Message Central: https://www.messagecentral.com/en-in/sms-guideline/india · **S43** TRAI press releases 67/2024 and 80/2024 (URL whitelisting from 1 Oct 2024): https://trai.gov.in/sites/default/files/PR_No.67of2024.pdf ; https://trai.gov.in/sites/default/files/PR_No.80of2024.pdf
- **Kolkata:** **S30** Urban Company Kolkata salon at home: https://www.urbancompany.com/quick-links/kolkata-salon-at-home · **S31** Mint Kolkata (Nov 2025), "Home grooming snaps up market share from salons": https://www.magzter.com/nb/stories/newspaper/Mint-Kolkata/HOME-GROOMING-SNAPS-UP-MARKET-SHARE-FROM-SALONS · **S32** Kolkata district, 2011 census languages: https://en.wikipedia.org/wiki/Kolkata_district · **S33** WedMeGood, Bengali panjika marriage dates 2027: https://www.wedmegood.com/blog/bengali-panjika-marriage-dates-2027-bengali-wedding-dates-that-you-need-to-save/ · **S34** Bangladate Today holiday listings (Pohela Boishakh 14 Apr 2027): https://www.bangladatetoday.com/holidays/durga-puja · **S35** Drik Panchang, Jamai Shashti 2027: https://www.drikpanchang.com/festivals/jamai-shashti/jamai-shashti-date-time.html?year=2027 · **S36** Millennium Post, half-day holiday on Jamai Sasthi: https://www.millenniumpost.in/bengal/half-day-holiday-on-jamai-sasthi-519664 · **S37** Drik Panchang, Durga Puja 2027: https://www.drikpanchang.com/navratri/durga-puja/durga-puja-calendar.html?year=2027 · **S38** Kali Puja 2027 (West Bengal): https://www.officeholidays.com/holidays/india/west-bengal/kali-puja ; https://www.calendarr.com/india/kali-puja · **S39** West Bengal shops law, weekly closing (Indian Kanoon): https://future.indiankanoon.org/doc/72700172/ · **S40** magicpin, salons in Kolkata: https://magicpin.in/blog/best-salons-in-kolkata · **S41** Financial Express Kolkata (Jan 2026), "Grooming grounds" (Looks Salon; partial snippet): https://www.magzter.com/de/stories/newspaper/Financial-Express-Kolkata/GROOMING-GROUNDS · **S42** The Telegraph, Neel Davids in Kolkata: https://obeta.ttef.in/my-kolkata/places/nepal-based-salon-chain-neel-davids-opens-its-first-premium-pamper-point-in-city/cid/1897606

### 16.4 Round-1 critique disposition

Status in v0.3: the 12 items round 2 found PARTIAL are now completed (see the R2 references).

| Finding | Disp. | Note | Finding | Disp. | Note |
|---|---|---|---|---|---|
| C-01 | Accepted | 40 P0, 24 BRs, 21 keys | C-02 | Accepted | Completed: per-customer lock and index, I7/I8 (R2-04, R2-08) |
| C-03 | Accepted | Completed: stable chair numbers, FREE removed first (R2-10) | C-04 | Accepted | Travel buffer, Arrive-by |
| C-05 | Accepted | Completed: T18–T22, Restore (R2-05) | C-06 | Partially | Online-only per direction; completed presence model (R2-03) |
| C-07 | Accepted | Stop joins vs Break | C-08 | Partially | (a)(b)(d) done; CLOSING waits for MISSED (R2-22); DAY_CLOSED not restorable (customers told) |
| C-09 | Accepted | Cutover; next-day effect (R2-07) | C-10 | Accepted | Sequential parties |
| C-11 | Accepted | Time-based near; "entries" wording | C-12 | Accepted | Give-up rule in BR-19 |
| C-13 | Accepted | Serialised; late cancel | C-14 | Accepted | T9 (with hold), T10 |
| C-15 | Accepted | distance − accuracy rule | C-16 | Accepted | Completed: I'm-here check, no-fix cap, "harmless" removed (R2-02) |
| C-17 | Accepted | Completed: channel precedence, opt-out, "acknowledged" defined (R2-23) | C-18 | Partially | Private feedback; average public behind a flag (L6) |
| C-19 | Partially | Completed: finalisation defined (R2-01); auto-block off | C-20 | Partially | Global › Salon per direction; precise resolution (R2-07) |
| C-21 | Accepted | Completed: PII out of logs; ADM-09 (R2-11, R2-12) | C-22 | Accepted | No walk-in phone; joint fiduciary flagged (Q6) |
| C-23 | Accepted | tealDeep; chip tones; muted fixed (R2-31) | C-24 | Accepted | Kolkata; Bengali, English, Hindi |
| C-25 | Accepted | Zero typing | C-26 | Accepted | Privacy board |
| C-27 | Accepted | Completed: AGENT role (R2-13) | C-28 | Partially | Completed: acceptance criteria for QUE, join, trust, feedback, config vectors, ADM-09; not Given/When/Then for every row (length) |
| C-29 | Accepted | Completed: I'm here from Waiting, coverage, Start fallback (R2-24) | C-30 | Accepted | Decided: L1, L2 |
| C-31 | Accepted | No glow; narrow asset question (Q3) | C-32 | Accepted | 2.95:1; on-dark variant required |
| C-33 | Accepted | K counts uncalled entries | C-34 | Accepted | Owner-initiated window min(2, grace/2) |
| C-35 | Accepted | 10 × chairs; Puja load test | C-36 | Accepted | Owner PIN; reset by OTP |
| C-37 | Accepted | Owner deletion rule | C-38 | Accepted | OTP limits, app hash, caps |
| C-39 | Accepted | No extensions | C-40 | Accepted | One salon per owner; device tunables |
| C-41 | Accepted | Versions, snapshot, Chair | C-42 | Accepted | Support contacts required (OS-3) |
| C-43 | Accepted | Numbering; optional-feature flags | C-44 | Accepted | "N in line (M people)" |
| C-45 | Accepted | Superseded: no Places in v1 | C-46 | Accepted | 3 keys; checklist |
| C-47 | Accepted | Read-only templates; DLT milestone | C-48 | Accepted | 18+ decided (L7); counsel open (Q6) |
| C-49 | Accepted | INR by 31 Dec 2026, cited to Meta (S13) | | | |

### 16.5 Round-2 critique disposition

| Finding | Disp. | Note | Finding | Disp. | Note |
|---|---|---|---|---|---|
| R2-01 | Accepted | BR-19 finalisation; sweeper; diagram fixed | R2-02 | Accepted | I'm-here fix check; ≤ 2 no-fix joins per salon; owner Confirm arrival; claim removed |
| R2-03 | Accepted | Heartbeat + FCM ping-ack; freeze at 5 min, joins blocked at 10; board mode | R2-04 | Accepted | User lock first, partial unique index, rolling 24 h |
| R2-05 | Accepted | T18–T21; serve-now chair order in BR-07 | R2-06 | Accepted | "Done & removed today" + Restore (T22) |
| R2-07 | Accepted | BR-24 order, masking, clamping, next-day keys, test vectors | R2-08 | Partially | I7 as proposed. I8 stated as call-time fairness, because the prefix form is legitimately broken when a head entry becomes callable after later calls |
| R2-09 | Accepted | Expired → MISSED. Within grace: displace the last-called (not "skip once"), which preserves I8 (superseded in v0.5, D-40) | R2-10 | Accepted | Stable numbers; FREE first (superseded in v0.5, D-40) |
| R2-11 | Accepted | IDs only in events; audit hashes | R2-12 | Accepted | ADM-09 + 13 May 2027 milestone |
| R2-13 | Accepted | `AGENT` role | R2-14 | Accepted | Deadline columns + leader sweeper |
| R2-15 | Accepted | §5 fields and enums; ConfigChange defined | R2-16 | Partially | (a)(b)(f) decided in v0.4 (L9–L12, OS-1 to OS-3); (c)–(e) decided (L6–L8). The radius stayed an owner item and was decided at **6 km** (L4) |
| R2-17 | Partially | **Map view kept** (owner asked for discovery); Places and Geocoding dropped; agent-pin path defined | R2-18 | Accepted | Admin key AND daily toggle; not owner-editable |
| R2-19 | Accepted | All closes use Close-now semantics; no rating after auto-complete | R2-20 | Accepted | min(2, grace/2); radius ≤ 15 km, cap 60 min at 4 min/km |
| R2-21 | Accepted | 60 s hold | R2-22 | Accepted | CLOSING waits ≤ 30 min |
| R2-23 | Accepted | Channel precedence; None option; ack defined | R2-24 | Accepted | I'm here from Waiting; coverage metric |
| R2-25 | Accepted | Salon purge 30 days; customer deletion → LEFT | R2-26 | Accepted | Cutover 02:00–05:00; zero-downtime deploys |
| R2-27 | Accepted | More tab, draft accept, PIN reset, per-salon rates | R2-28 | Accepted | Suspension semantics (BR-20) |
| R2-29 | Accepted | Tunables list | R2-30 | Accepted | "entries" wording; called-ahead only; later of ETA and Arrive-by |
| R2-31 | Accepted | Muted `#475569` | R2-32 | Accepted | TRAI S43; Meta S13 |
| S1–S18 | Accepted | Merged into A1–A29 with corrected resolutions | Round-2 PARTIAL (12) | Accepted | Completed; see §16.4 |
