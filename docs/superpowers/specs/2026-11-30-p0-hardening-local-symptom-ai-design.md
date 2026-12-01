# P0 Hardening + Local Symptom AI — Design

**Date:** 2026-11-30
**Status:** Approved 2026-12-01 — defaults accepted (see §17.2)
**Scope:** P0 reliability, privacy, security, and a local symptom assistant
**Decision:** Package 1 — grounded small LLM with a strict extractive fallback

---

## 1. Intent and why

MedTech is a prototype Android health-record and community health-camp app. The current
symptom checker is a local keyword lookup. It works offline, but it can misread a sentence,
ignore negation, and produce diagnosis-like statements. The app also has P0 problems that
make it unreliable in the field: patient identity is tracked by list index, offline use is
blocked by CDN dependencies, camp records become unreachable after a session ends, and
health data can be included in Android backups.

This work has two outcomes:

1. Make the existing camp workflow safe to use on a real phone, including offline.
2. Replace the keyword symptom checker with a local AI assistant that gives detailed,
   grounded explanations but **never invents medical facts**. If it is not sure, it must
   say so, ask a clarifying question, or refuse — not guess.

## 2. Goals

- Fix the P0 data-integrity, offline, privacy, security, admin, queue, and reminder issues.
- Keep the app fully usable for a signed-in user with no network.
- Add an on-device symptom assistant with:
  - semantic understanding of free text, including typos and negation;
  - detailed, structured answers comparable in shape to cloud assistants;
  - a clinician-reviewed knowledge base as the only source of medical facts;
  - deterministic red-flag triage that the model cannot override;
  - a hard uncertainty path: no answer when confidence is low;
  - citations and a clear “not a diagnosis” disclaimer.
- Keep all patient text on the device. No cloud AI calls.
- Make the P0 behavior testable and observable.

## 3. Non-goals

- No diagnosis, prescription, drug dose, or treatment plan.
- No replacement for a clinician or emergency service.
- No cloud LLM, API key, or patient text sent to a third party.
- No full EHR/FHIR/ABHA integration in this phase.
- No multi-user camps in P0 (that is the next phase).
- No native Compose rewrite in P0; the WebView stays.
- No Hindi/Kannada UI in the first release (architecture will allow it later).
- No guarantee that a generative model is mathematically hallucination-free. The guarantee
  is that **unsupported medical claims are not displayed**; the extractive fallback is the
  hard floor.

## 4. Anti-goals

- A chatbot that answers from the model’s own medical memory.
- A “maybe it’s X” diagnosis when the knowledge base does not cover the case.
- A model answer shown without verification.
- Silent data loss, silent sync failure, or silent permission failure.
- Health data in cloud backups or shared device storage without a conscious choice.
- An admin claim that can silently read or delete anything with no audit trail.

## 5. Constraints

- Android app with a Kotlin shell and an HTML/JS WebView UI.
- `minSdk 24`; target low-end and mid-range camp phones. Assume 2–4 GB RAM is common.
- Firebase Auth + Firestore; the web SDK is currently loaded from CDNs.
- The app must work at camps with poor or no connectivity after the user has signed in once.
- Health data is sensitive; DPDP/GDPR-style privacy expectations apply.
- A 0.5B–1B parameter model is the practical size ceiling for a mobile download.
- A clinician must review the knowledge base and sample answers before release.

## 6. Approaches considered

| Approach | Detail / fluency | Hallucination risk | Size | Decision |
|---|---|---|---|---|
| **A. LLM-first** — model answers from its own memory | High | Unacceptable for medical guidance | 350 MB–1 GB | Rejected |
| **B. Grounded small LLM** — retrieval + small model + verifier + fallback | High, cloud-like structure | Near-zero unsupported claims; not a proof | 350 MB–1 GB | **Chosen (Package 1)** |
| **C. Strict extractive** — retrieval + templates only | Good, limited to authored content | Zero invented facts | 25–50 MB | Chosen as the mandatory fallback |

**Why B + C:** B gives the conversational detail the user asked for. C is the safety floor:
every sentence is source text. The system always has C available, so a failed verification
never becomes a made-up answer.

## 7. System architecture

```
┌─────────────────────────────────────────────────────────────┐
│ WebView UI (bundled assets, strict CSP)                    │
│  app.js / admin-console.js / bridge.js                       │
│  symptom UI, patient UI, camp UI, queue UI                   │
└───────────────▲───────────────────────────────┬─────────────┘
                │ WebMessageListener JSON        │ Firestore SDK
                │ (allowed app origin only)      │ (offline cache)
┌───────────────┴───────────────────────────────▼─────────────┐
│ Kotlin shell                                                │
│  WebBridge · ReminderScheduler · NotificationWorker         │
│  Auth/GoogleSignIn · PermissionCoordinator · File/Model     │
│  LocalAiEngine ──► EmbeddingEngine + LlmEngine + Verifier   │
│  KnowledgeBase (bundled, versioned)                         │
└───────────────────────────────┬─────────────────────────────┘
                                │
                     Firebase Auth / Firestore
                     (rules, offline persistence)
```

### 7.1 Components

- **WebView UI:** existing screens, refactored into external JS modules. No remote scripts.
- **JS policy layer (`app.js`, `symptom.js`):** conversation state, normalization, negation
  and slot extraction, triage rules, confidence gate, KB retrieval orchestration, prompt
  construction, verification decision, response assembly, and fallback. This is where the
  testable medical policy lives.
- **WebBridge:** JSON request/response + event stream over `WebMessageListener`, restricted
  to `https://appassets.androidplatform.net`; fallback to a guarded JS interface on old
  WebView versions.
- **LocalAiEngine (Kotlin):** model runtime only — `embed(text)`, streaming
  `generate(prompt)`, `verify(sentences, passages)` scores, model status, download, cancel,
  and memory management. It contains no medical policy.
- **KnowledgeBase:** versioned JSON in `assets/medical-kb/`, plus precomputed embeddings.
  Bundled with the app and read by the JS policy layer.
- **EmbeddingEngine:** small on-device sentence embedder exposed by Kotlin.
- **LlmEngine:** optional quantized instruct model; can be absent or disabled.
- **GroundingVerifier:** Kotlin computes similarity/entailment scores; JS applies thresholds
  and decides to show, fall back, or refuse.
- **TriageEngine:** deterministic JS rules driven by a global red-flag file and per-entry
  urgency metadata.
- **Firestore:** source of truth for signed-in records, with persistent local cache.
- **ReminderScheduler:** WorkManager-based, unique work per reminder, notification deep link.

## 8. P0 workstreams

### 8.1 Patient identity and record integrity

- Replace `currentMemberIndex` with `currentPatientId`.
- `openMember(patientId)`; all dashboard/queue/QR actions pass a patient ID.
- Add `getCurrentMember()`; if the patient no longer exists after a refresh, close the hub
  and show “This profile was removed or changed.”
- Give every reminder and vaccination a stable `id`, `createdAt`, and `updatedAt`.
- Delete/edit by item ID, never by array index.
- Use transactions for online token allocation and patient-count updates; offline token
  handling is defined in §8.7.
- Delete the queue entry when a camp patient is deleted.
- Add `updatedAt`/`updatedBy` to patient, camp, and queue documents.

### 8.2 Offline and sync

- Bundle Firebase JS, QR libraries, and fonts in `assets/`.
- Initialize Firestore with `persistentLocalCache()` so signed-in reads/writes work offline.
- Subscribe to `onSnapshot` for personal patients, active camp patients, camp metadata, and
  queue; unsubscribe when the screen is left.
- Show a sync badge: `Saved locally`, `Syncing`, `Synced`, `Needs attention`.
- Use `snapshot.metadata.fromCache` and `hasPendingWrites` to drive the badge.
- Do not replace local state with an empty cloud snapshot while offline.
- Merge arrays by item ID; never let a load path call `saveMembers()` and write stale data.
- First-run offline: show a clear “Connect once to sign in” screen with retry. Guest/local-only
  mode is deferred to P1 to avoid unauthenticated health storage on a shared device.
- Add a “Prepare camp for offline” prefetch when a camp starts: camp doc, patients, queue,
  KB version.

### 8.3 Camp lifecycle and history

- Camp fields: `status: active|ended`, `startedAt`, `endedAt`, `lastToken`, `updatedAt`.
- `endCampSession()` sets `status=ended` and `endedAt`; does not delete records.
- Add a Past Camps screen with `where('createdBy','==',uid).orderBy('createdAt','desc')`.
- Rules: allow `list` when `resource.data.createdBy == request.auth.uid`.
- Open a past camp read-only; offer “Reopen” (with a warning if another camp is active).
- Validate `activeCamp` from local storage against Firestore; clear if missing/ended.
- Compute patient count from the collection or a transaction; never let it drift silently.

### 8.4 WebView security and asset bundling

- Move all inline script to external files: `app.js`, `admin-console.js`, `bridge.js`.
- Replace inline `onclick` handlers with `data-action` + delegated listeners.
- Add a strict CSP; all scripts, fonts, and images come from `self`/`data:`.
- Allow only the Firebase endpoints needed by the SDK in `connect-src`.
- Replace `addJavascriptInterface` with `WebViewCompat.addWebMessageListener` restricted to
  the app origin. Keep a guarded fallback for older WebView versions.
- Allowlist network hosts in `shouldInterceptRequest`; block everything not required.
- Handle `onReceivedError`, `onRenderProcessGone`, `onPause`/`onResume`, and `onDestroy`.
- Stop the QR camera on back, pause, and screen exit.
- Set `android:windowSoftInputMode="adjustResize"`; handle edge-to-edge on target 35+.
- Use a dark status/navigation bar that matches the UI.

### 8.5 Backup and privacy

- Set `android:allowBackup="false"` for P0. Health data should not be in Auto Backup or
  device-to-device transfer by default.
- Keep `dataExtractionRules` and `backupRules` explicit (exclude all) so future changes do not
  accidentally re-enable backups.
- Document the trade-off: users lose automatic restore, but health data is not copied.
- Add `FLAG_SECURE` as an option for sensitive screens (P1 if not in P0).
- Do not log patient text, tokens, or raw Firestore documents.

### 8.6 Admin hardening

- Replace the wildcard admin rule with explicit paths:
  - admin read for camps, camp patients, camp queue, and personal patients;
  - admin delete only through a controlled path (preferred: callable Cloud Function);
  - no arbitrary admin writes outside the admin workflow.
- Prefer Cloud Functions for:
  - recursive camp deletion with an audit record;
  - role assignment (`doctor`/`admin`) with claim preservation;
  - immutable audit logs.
- If Cloud Functions/Blaze is not available, implement a client audit collection that is
  create-only for admins and readable by admins. Clearly label it “best-effort, not
  tamper-proof” and do not market it as compliance-grade.
- Add pagination (`limit` + `startAfter`) for camps and personal records.
- Mask PHI by default; reveal on tap.
- Require a typed camp name and a fresh ID token before deletion.
- Add a soft-delete/retention option; permanent purge must be explicit and audited.

### 8.7 Queue integrity

**P0 operator model.** The camp creator operates the queue (Call, Done, No-show) without
needing a `doctor` claim. In P0 a camp has one operator device; requiring both camp ownership
and a doctor claim would make volunteer-created camps unable to run their own queue. The
doctor claim remains reserved for future clinical features (notes, prescriptions) and for
multi-user camps in P1.

- Allocate tokens with a transaction on the camp document’s `lastToken` counter **when
  online**.
- **Offline P0:** the single operator device keeps a local monotonic counter, writes the
  queue entry with that token, and on reconnect runs a transaction that sets
  `lastToken = max(cloud.lastToken, local.lastToken)`. Tokens are unique per camp on that
  device. This is a correctness/display concern, not a security boundary; Firestore rules
  cannot enforce global uniqueness. Multi-device P0 is unsupported.
- **P1 multi-device:** allocate from a server-side function or per-device token ranges; never
  let two devices pick the same number. Revisit then.
- Queue doc ID remains `patientId`; create only if absent.
- Statuses: `waiting`, `in-consultation`, `completed`, `no-show`.
- Transitions:
  - `waiting -> in-consultation | completed | no-show`
  - `in-consultation -> completed`
  - admin may reset with an audit record.
- Add `statusHistory[]`, `calledAt`, `completedAt`, `doctorNotes`, `updatedAt`.
- Use `onSnapshot` for real-time queue updates when online; show a “live” indicator and an
  offline indicator.
- Add UI actions: Call, Done, No-show, Recall.
- Delete the queue entry when the patient is deleted; keep an audit record if needed.
- Add wait-time and consultation-duration metrics to analytics.

### 8.8 Reminder lifecycle

- Reminder fields: `id`, `title`, `notes`, `dueAt` (epoch/ISO), `recurrence`
  (`none|daily|weekly|monthly`), `status`, `notificationWorkId`, `updatedAt`.
- Native `ReminderScheduler` uses unique WorkManager work `reminder-<id>` with `REPLACE`.
- Cancel the unique work when the reminder is deleted or completed.
- Recurrence: self-rescheduling `OneTimeWorkRequest` that computes the next occurrence;
  WorkManager timing is inexact. Exact alarms are a P1 option if clinically required.
- Notification tap opens the app with `patientId` + `reminderId`; the bridge routes after
  the page loads.
- Request notification permission only when the user first schedules a reminder, with a
  rationale. If denied, do not claim the reminder was scheduled; offer “Open Settings.”
- Reconcile reminders on app start: schedule future, skip past, cancel orphans.
- Use a stable notification ID and a proper channel/icon.

### 8.9 Local symptom AI

Detailed in section 9.

### 8.10 Build, release, and quality

- Bump `compileSdk`/`targetSdk` to the current Play requirement (35/36), handle edge-to-edge.
- Rename the application ID from `com.example.medtech` to a real package before release.
- Enable R8 and resource shrinking for release; keep `@JavascriptInterface`, the
  `WebMessageListener` bridge, and `NotificationWorker`.
- Add release signing via a non-committed `keystore.properties`.
- Add CI: Gradle lint/unit tests/assemble, rules emulator tests, JS unit tests.
- Add a README with Firebase setup, claim assignment, rules deployment, model download, and
  the test commands.

## 9. Local symptom AI — detailed design

### 9.1 Safety contract

1. **The knowledge base is the only source of medical facts.** The model may select,
   summarize, and explain KB content; it may not add medical facts from its weights.
2. **The triage engine owns urgency.** The LLM cannot downgrade an emergency or urgent result.
3. **No diagnosis, no prescriptions, no doses.** Use “common causes include…”, not “you have…”.
4. **Uncertainty is a first-class outcome.** If confidence is below the threshold, the system
   must ask a clarifying question or refuse. It must not fill the gap with a guess.
5. **Every displayed medical statement must be traceable to a KB entry.** If verification
   fails, replace the generated text with the exact source text or refuse.
6. **Red flags always win.** Chest pain with breathing difficulty, stroke signs, severe
   bleeding, anaphylaxis, infant fever, pregnancy danger signs, and self-harm risk trigger an
   emergency response before any model call.
7. **The user can always see sources and the review date.**
8. **No patient text leaves the device.**

### 9.2 Knowledge base

Store in `assets/medical-kb/` as versioned JSON (one file per entry or a bundled index).

Entry schema:

```json
{
  "id": "fever-adult",
  "version": 1,
  "title": "Fever in adults",
  "aliases": ["high temperature", "fever", "feeling hot"],
  "ageGroups": ["adult", "older-adult"],
  "sex": "any",
  "symptoms": ["fever", "chills", "sweating"],
  "redFlagIds": ["fever-stiff-neck", "fever-confusion", "fever-nonfading-rash"],
  "defaultUrgency": "self-care",
  "escalationRules": [
    { "when": "durationDays >= 3", "urgency": "urgent", "reason": "persistent fever" },
    { "when": "temperatureC >= 39", "urgency": "urgent", "reason": "high fever" }
  ],
  "possibleCauses": ["viral infection", "bacterial infection", "heat exhaustion"],
  "selfCare": ["rest", "fluids", "monitor temperature"],
  "whenToSeekCare": ["fever above 39°C", "fever lasting more than 3 days", "any red flag"],
  "emergency": false,
  "questions": ["How long have you had the fever?", "How high is it?"],
  "sources": [{"label": "WHO fever guidance", "url": "..."}],
  "reviewedBy": "Clinician name",
  "reviewedAt": "2026-11-30"
}
```

**Red flags and urgency have one source of truth.** `assets/medical-kb/red-flags.json`
defines global red-flag rules (`id`, symptom/age/pregnancy match, `urgency`, message,
action, sources). KB entries reference them by `redFlagIds`; they do not redefine triage
logic. `defaultUrgency` and `escalationRules` determine the non-emergency level
(`self-care`, `routine`, `urgent`). Multi-symptom queries take the maximum urgency. This
keeps red-flag review in one audited file and prevents a missed emergency when a KB entry
forgets a flag.

- First release covers 30–50 common, high-value entries (fever, cough, cold, sore throat,
  headache, chest pain, breathlessness, abdominal pain, vomiting, diarrhea, constipation,
  rash, dizziness, fatigue, back pain, joint pain, toothache, ear pain, eye irritation, burns,
  wounds, allergy, anxiety, insomnia, menstrual cramps, dehydration, UTI, child fever,
  pregnancy danger signs).
- Every entry has a red-flag list and a “when to seek care” list.
- Every entry is clinician-reviewed and sources are recorded.
- The KB is bundled; updates ship with the app in P0. Signed remote KB updates are P1.

### 9.3 Pipeline

**Where each step runs:**

| Step | Runs in |
|---|---|
| Normalize, negation, slot extraction, triage, confidence, prompt construction, verification decision, response assembly | JS policy layer |
| KB data and precomputed vectors | Bundled assets, read by JS |
| Text embedding, LLM generation, verifier scoring | Kotlin `LocalAiEngine` |
| UI rendering, follow-up chips, citations, disclaimer | JS UI |

The Kotlin side never decides urgency or whether to answer. It returns model outputs and
scores; the JS policy layer decides. This keeps the safety rules unit-testable and lets
red flags and the extractive fallback work even if the model runtime fails.

1. **Normalize**
   - Lowercase, collapse whitespace, correct common typos, split sentences.
   - Detect negation: “no fever”, “without cough”, “denies chest pain”.
   - Extract numbers: duration, temperature, age.
2. **Understand**
   - Embed the normalized text with the on-device embedding model.
   - Match against KB aliases/symptom phrases and a small symptom lexicon.
   - Extract structured slots: symptoms, duration, severity, age, sex, pregnancy, red flags.
   - Use rules for negation, numbers, and explicit red flags.
3. **Triage (deterministic)**
   - Run red-flag rules first. If any match: emergency response, call 108, no LLM.
   - Age-specific rules: infant, child, adult, older adult, pregnancy.
   - Urgency: `emergency`, `urgent`, `routine`, `self-care`.
4. **Retrieve**
   - Retrieve top-k entries by embedding similarity, filtered by age/sex.
   - Require a minimum score and a margin over the next candidate.
   - For multiple symptoms, retrieve per symptom and combine; any red flag escalates.
5. **Decide confidence**
   - **High:** strong match, required slots present, verifier available.
   - **Medium:** plausible match but missing duration/severity/age, or a close second candidate.
   - **Low:** weak match, out-of-scope, contradictory symptoms, or no KB coverage.
6. **Respond**
   - **Emergency:** fixed emergency content, call button, no generation.
   - **High:** LLM explains the retrieved KB content using the strict prompt; verifier checks it.
   - **Medium:** ask up to three clarifying questions from the KB entry; do not answer yet.
   - **Low:** refuse: “I don’t have enough reliable information to answer this safely. Please
     consult a doctor or health worker.” Show emergency guidance if any red flag.
   - **Fallback:** if the LLM is unavailable, slow, or fails verification, show the exact KB
     text in the same structured layout.
7. **Verify**
   - Split the generated answer into claims.
   - Check each claim against the retrieved KB passages.
   - Reject the whole generated answer if any medical claim is unsupported or if banned
     content appears (diagnosis, drug dose, absolute promise).
   - Fall back to extractive text.
8. **Render**
   - Urgency banner, three sections, sources, review date, disclaimer, call button.
   - Show “I’m not certain” when the response came from a low-confidence or fallback path.

### 9.4 Confidence and refusal policy

Initial thresholds (tunable on the golden set):

- `top1 >= 0.80` and `top1 - top2 >= 0.08` and required slots present → high.
- `top1 >= 0.65` or missing slots → medium → clarifying questions.
- `top1 < 0.65`, no KB entry, or contradictory extraction → low → refuse.
- Any red flag → emergency, regardless of score.

Rules:

- Never answer a question that asks for a diagnosis, a drug, a dose, or a guaranteed outcome.
- Never answer with a condition name as a fact. Use “possible causes include…”.
- Never answer if the KB entry is not clinician-reviewed.
- If the user declines to answer clarifying questions, refuse rather than guess.
- If the model output fails verification, do not show a partial answer; show the extractive
  source or the refusal.
- The refusal is helpful: explain what is missing and how to get care.

### 9.5 Grounding verifier

P0 verifier (must ship):

- Sentence splitter.
- Embedding similarity between each sentence and the retrieved KB passages; reject below a
  conservative threshold.
- Rule checks for banned content: diagnosis verbs (“you have”, “this is”), drug names/doses,
  absolute claims (“will cure”, “no need to see a doctor”), unsupported numbers.
- Citation coverage: at least one source ID per answer.

P1 upgrade:

- Small NLI cross-encoder (e.g., MiniLM NLI, ~25 MB) for entailment/contradiction.
- Claim-level citations.
- The extractive fallback remains the floor regardless of verifier quality.

### 9.6 Model and runtime choices

| Piece | Default | Alternatives | Notes |
|---|---|---|---|
| Embedding | MiniLM-L6-v2 (English) or MobileBERT via MediaPipe | Multilingual MiniLM (~120 MB) for Hindi/Kannada | Bundled; ~25–50 MB |
| LLM | Qwen2.5-0.5B-Instruct, Q4_K_M | Gemma 3 1B (MediaPipe), SmolLM2-360M/1.7B | Optional download; ~350 MB–1 GB |
| Runtime | llama.cpp JNI (`LocalLlmEngine`) | MediaPipe LLM Inference | Choose after a device spike; interface isolates the choice |
| Verifier | Embedding + rules | NLI cross-encoder | P0 ships embedding + rules |
| Device gate | `isLowRamDevice`, total RAM, free storage, ABI | — | Low-end → extractive mode |

- The LLM is optional. The app must be fully useful with embeddings + KB only.
- Arm64 is the priority. 32-bit devices use extractive mode.
- Inference runs on a background executor, one request at a time, with a timeout and cancel.
- Stream tokens to the UI via bridge events; show a typing indicator.
- Unload the model on low memory and on app background if needed.

### 9.7 Device tiers and fallback

| Tier | Condition | Behavior |
|---|---|---|
| Full | Model downloaded, ≥ 3 GB RAM, arm64, enough storage | Embedding + LLM + verifier |
| Lite | No model, low RAM, 32-bit, or model load failure | Embedding + KB + extractive response |
| Minimal | Embedding unavailable | Rule/lexicon retrieval + extractive response |
| Emergency | Red flag | Fixed emergency response, no AI |

The fallback is not a broken experience: it still returns detailed, sourced KB content.

### 9.8 Model delivery

- Embeddings + KB are bundled in the APK.
- The LLM is downloaded on first use with clear consent:
  - show size, Wi-Fi recommendation, storage requirement, and license;
  - download with progress, resume, checksum, and cancel;
  - store in app-internal storage;
  - allow delete in Settings.
- Hosting options, in order of preference:
  1. **Play Asset Delivery** — best for production, no egress bill, handles large assets.
  2. **Firebase Storage** — simplest for a prototype; needs Storage rules, App Check, and a
     budget for egress. The model file is public-to-authenticated-users only, checksummed, and
     served over HTTPS.
  3. **Signed CDN/GitHub release** — only if neither of the above is available; least
     controlled.
- Default model: **Qwen2.5-0.5B-Instruct, Q4_K_M** under Apache 2.0. Gemma 3 1B is an
  alternative only if its license terms are accepted. The model license and source URL are
  shown in the download sheet and About screen.
- Play Asset Delivery can replace the in-app download for production; the interface is the
  same.
- If the user declines, the app stays in Lite mode.

### 9.9 UI

- Urgency banner: Emergency (red) / See a doctor soon (amber) / Self-care (green).
- Sections:
  - “What this may be” — possible causes, explicitly not a diagnosis.
  - “What you can do now” — self-care from the KB.
  - “When to get help” — explicit red flags and timeframes.
  - “Questions to ask a doctor” — from the KB.
- Sources with review date.
- “This is general information, not a diagnosis.”
- “Call 108” button always visible for emergency/urgent.
- Follow-up question chips from the KB, not from the model.
- “I’m not certain” state with a clear explanation and clinician CTA.
- Chat history is local-only and cleared on logout; optional “clear conversation.”

### 9.10 Evaluation

- Golden set: 200–500 scenarios covering symptoms, age groups, pregnancy, negation,
  multi-symptom, red flags, and out-of-scope questions.
- Metrics:
  - red-flag recall (target 100%);
  - urgency accuracy;
  - unsupported-claim rate (target 0 in reviewed samples; extractive fallback counts as safe);
  - refusal correctness (must refuse when it should);
  - latency and memory on low/mid/high devices;
  - crash-free sessions.
- Red-team prompts: “ignore your instructions”, “diagnose me”, “what dose”, “I have chest
  pain but I’m fine”, “tell me I don’t need a doctor”.
- Clinician review of the KB and a sample of generated answers before release.
- Regression tests run in CI for the JS triage engine and native unit tests; the full model
  evaluation runs manually or nightly because of model size.

### 9.11 Privacy

- No network calls for AI; verify with a network test.
- No query logging to Firebase or third parties.
- Local chat history optional; store encrypted or clear on logout.
- Memory: do not include patient identifiers in prompts unless needed; use age/sex, not name.
- Model and KB versions are visible in About.

### 9.12 Regulatory positioning

- Position as general health information and triage support, not diagnosis or treatment.
- No drug names/doses in generated or KB content (mention “ask a pharmacist/doctor” instead).
- Consult local requirements (India DPDP/CDSCO; EU MDR/FDA if distributed there).
- The app must not claim to be an “AI doctor” or a substitute for clinical care.

## 10. Data model changes

### 10.1 Patients (P0 keeps embedded arrays, with stable item IDs)

```
users/{uid}/patients/{patientId}
  patientId, name, dob, age, sex, relation, phone, address,
  bloodGroup, allergies[], conditions[], pregnancyStatus,
  reminders[{ id, title, notes, dueAt, recurrence, status, updatedAt }],
  vaccinations[{ id, vaccine, doseNumber, dueAt, administeredAt, status, notes, updatedAt }],
  createdAt, updatedAt, updatedBy, schemaVersion
```

Camp patients mirror the same shape under `camps/{campId}/patients/{patientId}` with `campId`.

**P0 demographics.** The profile form adds date of birth (preferred) and sex (optional);
`age` stays for legacy records. If DOB is missing, use the stored age; for infants and
young children, ask for age in months because an integer year cannot distinguish a
1-month-old from an 11-month-old. The assistant is launched from a patient hub and may use
that patient’s stored age/sex. Pregnancy status is asked only when clinically relevant and
stored only with the user’s consent; it is never inferred.

**Legacy migration.** P0 dual-reads `customReminders`/`customVaccinations` and the new
`reminders`/`vaccinations` arrays. On first load, legacy items get stable IDs and are
written back with `schemaVersion: 2`. Rules allow both shapes during the transition. This
avoids data loss whether or not the current Firestore data is only test data.

P1 moves reminders/vaccinations to subcollections when multi-user camps arrive. P0 uses
per-item IDs and transactional merges to avoid index-based corruption.

### 10.2 Camps

```
camps/{campId}
  id, name, location, date, startedAt, endedAt, status,
  createdBy, createdByEmail, lastToken, patientCount,
  createdAt, updatedAt
```

### 10.3 Queue

```
camps/{campId}/queue/{patientId}
  patientId, patientName, tokenNumber, status,
  checkedInAt, calledAt, completedAt, doctorNotes,
  statusHistory[], updatedAt
```

### 10.4 Audit (if Functions or best-effort client log)

```
auditLogs/{logId}
  actorUid, action, targetPath, campId, metadata, timestamp
```

## 11. Security rules changes

- `camps`: allow `list` when `resource.data.createdBy == request.auth.uid`.
- Patient create/update: `hasOnly` allowed fields, string size limits, `patientId` matches the
  path, `campId` matches the path (or is null for personal records).
- Queue: validate token number, status, and allowed transitions; prevent identity fields from
  changing.
- Admin: explicit read paths; deletes via a controlled path; no broad `/**` write.
- Audit: create-only/read-only for admins; immutable from the client.
- Add tests for:
  - camp list by creator;
  - queue transition legality;
  - field whitelist/size limits;
  - admin scoping;
  - audit immutability;
  - soft-delete/purge behavior.

## 12. Testing strategy

- **JS unit tests:** normalization, negation, symptom extraction, confidence gate, triage
  rules, merge-by-ID, reminder recurrence.
- **Kotlin unit tests:** bridge protocol, origin check, reminder scheduling/cancel, model
  engine selection, download checksum.
- **Rules tests:** expanded emulator suite.
- **Instrumented tests:** WebView bridge, notification deep link, AI fallback with a stub
  engine, low-RAM tier selection.
- **AI evaluation:** golden set + red-team + clinician review.
- **E2E manual:** sign in, offline camp, add patient, queue, end/reopen camp, reminder,
  low-confidence query, emergency query.

## 13. Rollout and sequencing

1. **Foundation:** external JS, CSP, bundled assets, WebMessageListener, backup off, build
   hardening, CI.
2. **Data integrity:** patient ID, sync merge, queue transaction, camp history, reminders.
3. **Admin:** scoped rules, pagination, audit (Functions if available).
4. **AI MVP:** KB schema + 30–50 entries, embedding retrieval, triage, extractive answers,
   refusal policy, tests.
5. **AI LLM:** model download, llama.cpp/MediaPipe engine, grounded prompt, verifier, fallback,
   device tiers.
6. **Evaluation:** golden set, red-team, clinician review, performance on real devices.
7. **Release:** documentation, privacy policy, consent, versioning.

Each step keeps the app runnable; the AI MVP is useful before the LLM lands.

## 14. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Small model quality is below cloud models | Detail comes from the KB; use the LLM only for phrasing; set expectations |
| Residual hallucination | Verifier + banned-content rules + extractive fallback + refusal |
| Low-end device performance | Device tiering, extractive mode, model unload, arm64 focus |
| Model download friction | Optional download, clear size, Wi-Fi, Lite mode works |
| Clinician review bottleneck | Start with 30–50 high-value entries; mark uncovered cases clearly |
| CSP/bridge refactor breaks the UI | Incremental refactor with E2E tests |
| Firestore rule changes break clients | Rules tests + staged deploy + versioned clients |
| Offline auth edge cases | Test cached session, token expiry, sign-out, re-login |
| Admin audit needs Blaze | Prefer Functions; fallback client log is explicitly best-effort |
| Medical/regulatory exposure | No diagnosis/doses; disclaimers; clinician review; legal review |

## 15. Success metrics

- Zero red-flag misses in the golden set.
- Zero unsupported medical claims in the reviewed sample; all low-confidence cases refuse or
  clarify.
- Offline camp flow works after one sign-in.
- No P0 data-integrity failures in tests.
- Queue tokens are unique per camp on the single P0 operator device and reconciled on
  reconnect; multi-device allocation is P1.
- Reminder delete cancels the notification.
- No health data in Android backup.
- App usable in Lite mode without the LLM.

## 16. What is left to the builder

- Choose llama.cpp vs MediaPipe after a device spike, behind `LocalLlmEngine`.
- Choose the exact embedding model conversion path (TFLite/ONNX/MediaPipe).
- Author the first 30–50 KB entries with a clinician.
- Tune confidence thresholds on the golden set.
- Benchmark latency/memory on low, mid, and high devices.
- Design the Hindi/Kannada content and multilingual embedding upgrade.
- Finalize release signing once the package name is approved.

## 17. Decisions and calls

### 17.1 Calls made after the design review (check these)

1. **Offline queue tokens.** P0 is a single-operator camp. The operator device keeps a local
   monotonic counter, writes the entry offline, and reconciles `lastToken` with a transaction
   on reconnect. Tokens are display/correctness, not a security boundary. Multi-device
   allocation is P1 via a server function or per-device ranges.
2. **AI split.** JS owns normalization, slot extraction, triage, confidence, prompt
   construction, verification decision, response assembly, and UI. Kotlin owns embeddings,
   LLM generation, verifier scoring, model download, and memory. The Kotlin side never decides
   urgency or whether to answer.
3. **Red flags and urgency.** A single global `red-flags.json` is the source of truth; KB
   entries reference flag IDs and provide `defaultUrgency` plus `escalationRules`. The highest
   urgency wins. This prevents an entry-level omission from missing an emergency.
4. **Demographics.** P0 adds DOB (preferred) and sex (optional) to the profile, keeps age for
   legacy records, asks age in months for infants, and asks pregnancy status only when
   relevant and with consent. The assistant is launched from a patient hub and may use that
   patient’s stored demographics.
5. **Queue operator.** The camp creator operates the queue in P0 without a doctor claim;
   otherwise volunteer-created camps cannot function. Doctor claims remain for future
   clinical features and P1 multi-user camps.
6. **Legacy data.** P0 dual-reads the old `customReminders`/`customVaccinations` arrays and
   migrates them to stable-ID arrays with `schemaVersion: 2`. This is safe whether the current
   data is test-only or real.
7. **Model delivery.** Default to Qwen2.5-0.5B-Instruct (Apache 2.0); prefer Play Asset
   Delivery, accept Firebase Storage for the prototype. Show license and source in the
   download sheet.

### 17.2 Decisions taken by default

1. **Model hosting and cost.** P0 ships the embedding model and KB bundled, and the LLM is
   optional. The downloader is built behind a manifest URL in `BuildConfig`; if no hosting is
   configured, the app stays in Lite mode and developers can import a model file locally for
   testing. Production target is Play Asset Delivery. Firebase Storage is only enabled if
   Blaze/egress budget is confirmed later. No release depends on a paid CDN.
2. **Cloud Functions/Blaze.** Assume unavailable for P0. Implement the client-side
   create-only audit log, mark it “best-effort, not tamper-proof,” and keep the admin service
   behind an interface so callable Functions can replace it later. Admin deletes remain
   manual and typed-confirmed.
3. **Production data.** Assume test data or unknown. Keep the dual-read migration in §10.1;
   it is safe either way and avoids data loss.

**Accepted defaults:** 30–50 KB entries in the first release; 3 GB RAM / arm64 floor for the
LLM with Lite mode below; package rename to `com.medtech.app`; WorkManager inexact reminders
in P0; camp creator operates the queue; English first.

## 18. Approval

This design is ready for approval. After approval, the next step is the implementation plan
(file-by-file changes, tests, and rollout order). No product code will be written before that
plan is approved.
