# Third-party mod contract

This is the public author contract for **ordinary third-party Burrow mods**. The surrounding Burrow Tutor repository is also an installable, deliberately boring implementation of the contract.

!!! warning "Trusted code, not a sandbox"
    A mod is executable server and/or browser code. The forked host contains faults and narrows Core APIs, but is not an operating-system sandbox. Install only code you trust.

Privileged `system: true` mods and `systemCapabilities` are Core integration contracts, not ordinary third-party APIs.

## Package and releases

A repository contains one root `burrow.mod.json`; server/UI files use safe relative paths. Burrow installs the highest accepted tagged snapshot, not an arbitrary branch tip. Tags may be `YYYY.MM.DD[.N]`, SemVer, or either prefixed with `v`. A manifest `version` must match the tag after removing `v`.

```json
{
  "id": "my-mod",
  "name": "My Mod",
  "version": "2026.10.20",
  "server": "server/index.mjs",
  "ui": { "control": "ui/control.js", "settings": "ui/settings.js" }
}
```

`id` is lowercase kebab form, must match the install directory, and cannot be `mod-data`. `name` is required. Unknown fields are not capability negotiation.

A Settings module normally adds `contributions.settings` with 1–12 lowercase-kebab IDs. Each needs navigation/primary titles and `primary.capability: "settingsUi"`; `apiTargets` is supported only when a matching mod route target is declared.

## Activation and cleanup

Server ESM exports `activate(context)`. Register routes/tools/diagnostics during activation. It may return nothing, cleanup, or `{close()}`. Context exposes `id`, `api`, `tools`, `diagnostics`, `runtimeDiagnostics`, `settings`, `secrets`, `agents`, `operator`, `conversations`, `models`, `forge`, `scheduler`, and `logger`.

```js
export async function activate(context) {
  context.api.get('/status', async () => ({ ok: true }));
  return () => {};
}
```

## JSON routes

Use `context.api.get/post/put/patch/delete(path, handler)`. Paths are beneath `/api/mods/<id>`, `/` is the root, and `:parameters` are supported. Traversal, query/fragment text, encoded segments, malformed params, and duplicate method/path pairs fail activation.

Handlers receive `{auth:{enabled,authenticated},body,query,params,method,path,headers}`. Auth is trusted Core context; request data cannot forge it. API tokens are not operator sessions. Credential headers are stripped. Validate all inputs and apply domain authorization.

Return JSON or `{status?,headers?,body?}`. Generic routes are JSON-only. The normal route/tool deadline is 30 seconds; start durable long work asynchronously.

## Settings, secrets, and data

```js
await context.settings.get('name', fallback)
await context.settings.set('name', jsonValue)
await context.settings.delete('name')
await context.secrets.get('token')
await context.secrets.set('token', stringValue)
await context.secrets.has('token')
await context.secrets.clear('token')
```

Core binds storage to the manifest ID. Settings are JSON; secrets are encrypted strings. Empty/null secret writes clear. Never return secrets through routes, logs, tools, or UI initialization; expose a configured boolean instead. Settings/secrets survive update and uninstall.

Optional persistent files belong under `$BURROW_RUNTIME_ROOT/mods/mod-data/<id>/`. Core preserves this directory; the mod owns its schema, locking, encryption, backup, migration, and deletion.

## Agent tools

```js
context.tools.register({
  name: 'my_lookup',
  description: 'Look up a record.',
  inputSchema: { type:'object', additionalProperties:false, properties:{id:{type:'string'}}, required:['id'] },
  async handler(args, caller) {
    if (caller.signal.aborted) throw new Error('cancelled');
    return { ok:true, id:args.id };
  }
});
```

Names allow letters/digits/`.`/`_`/`-`; schemas must be JSON-serializable object schemas. Core AJV-validates without coercion/defaults/stripping; handlers still own domain validation. Arguments are model-supplied. Caller identity and abort signal are frozen Core context.

Tools publish under `mod.<id>`. Default `grant-required` availability uses per-agent MCP grants; installation grants nothing. Advanced `mod-authorized` tools must enforce their own per-agent/per-record authorization. Secrets require documented protected-result envelopes; ordinary JSON is visible.

## Generic Core capabilities

Ordinary mods may call `agents.list`, asynchronous `agents.turns.submit/read/cancel`, mod-owned `agents.sessions.create/model/setModel`, `operator.displayIdentity`, `operator.timezone`, paged conversation list/read, model list/generateText and durable `models.generations.submit/read`, generic Forge images, and owner-scoped scheduler list/read/create/update/delete/runs/trigger. Model credentials remain in Core; generation uses `tools:null` and does not mutate chat. Scheduler jobs are bound to the mod. Use the scheduler, not private recurring timers. At most four generic capability calls are active per mod.

### Externally initiated agent turns (ordinary mods)

```js
const accepted = await context.agents.turns.submit({
  agentId, sessionId, message, idempotencyKey,
}); // { turn, replayed }
const turn = await context.agents.turns.read(accepted.turn.id);
```

This is the generic ingress for a message accepted by an external transport/product into an agent's ordinary chat-turn pipeline. Submission requires a registered enabled agent, an explicit non-empty durable session ID, a non-empty prompt (maximum 100,000 characters), and a stable non-empty mod-local idempotency key (maximum 256 characters). Core binds the trusted installed mod ID. Retrying the exact agent/session/message/key returns the same turn with `replayed: true`, even if that agent was disabled after acceptance; reusing a key for changed input fails with `mod_external_turn_idempotency_conflict`.

Persist product intent/key before submission and retain the returned turn ID. `submit` returns promptly after durable acceptance: return the receipt from the HTTP route, then poll `read` in a later request rather than awaiting model completion. Turn IDs and keys are same-mod scoped. The public turn/result is bounded and omits prompts, tools/results, traces, credentials, provider/model configuration and runtime paths. Same-mod ownership does not replace product-level authorization for an external user or record.

Receipts/results survive mod-child and ordinary host reload. In-flight work does not promise Core-process restart recovery: prior queued/running work becomes `interrupted`. Retrying the same key returns that interrupted receipt and cannot duplicate work; a deliberate new attempt needs a new logical key. Core supports cooperative same-mod `agents.turns.cancel(turnId)`, returning `{ turn, cancellationRequested }`. Poll `read` until terminal; accepted cancellation ends `interrupted` / `cancelled_by_mod`. It cannot roll back tool effects or immediately stop non-cooperative execution. Tutor’s example routes only submit/read.

Optional `attachments` carries normalized ChatAttachment content, including supported inline image data URLs, never transport URLs or credentials. Content and metadata are part of idempotent identity and retained with the durable receipt; public turn projections omit them. Omitted attachments and `[]` are equivalent. The normal image-content limit is 30,000,000 characters including the data-URL prefix, with provider/model limits still applying. Tutor’s text-only lab does not accept attachments.

Optional `displayMessage` (non-empty, at most 100,000 characters) supplies human-visible transcript text distinct from model-facing `message`; omitted text defaults to `message` and both participate in idempotent identity. The Tutor route does not accept this option.

Core also provides `agents.sessions.create({agentId,idempotencyKey})`, `model({agentId,sessionId})`, and `setModel({agentId,sessionId,connectionId,model})`. Create is mod-key-idempotent and does not clear prior conversations or cancel turns. Model controls require a session created by that same mod; legacy IDs cannot be adopted. Supply both model IDs or both `null` to clear. This changes subsequent session turns only, not an active turn or the global agent default. These controls are not implemented by Tutor’s lab.

See the focused [Advanced external agent-turn lesson](advanced/external-agent-turns.md) for the disabled-by-default operator route, durable retry and later-poll scaffold.

### Durable isolated text generation

`models.generations.submit({connectionId,model,prompt,maxTokens?,effort?,temperature?,idempotencyKey})` accepts work durably and returns `{job,replayed}`; poll `models.generations.read(jobId)` later. Stable keys are required (at most 256 characters), owner-scoped, and conflict if reused for different input. Prompts are at most 100,000 characters; returned text is bounded to 64,000. States are `queued`, `running`, `succeeded`, `failed`, or `interrupted`. No tools or chat session are involved. There is no cancel API. Startup interrupts unfinished jobs rather than replaying uncertain provider work; shutdown aborts active provider calls and drains persistence. See the [models lesson](advanced/models.md) for the consent-gated Tutor adapter and fixture limitations.

### Mod-owned native agents

Current Core adds `agents.owned.list/read/create/update`, owner-scoped `agents.owned.referenceImages.get/put/remove`, and activation-time `agents.context.register(provider)`. The ordinary `agents.list()` picker omits mod-owned identities whose `visibility.agents` flag is false. Ownership comes from the installed mod, not request input. These APIs are distinct from external-turn/session APIs; Tutor does not implement them. See [Agents and operator metadata](advanced/agents-operator.md#mod-owned-agents-and-per-turn-context) for input/output, lifecycle bounds and explicit coverage gaps.

### Shared context and completion metadata

Core also exposes activation-time `agents.context.registerShared(provider)` for bounded shared support text, distinct from owned-agent identity context, and `agents.runs.onCompleted/list/activity` for durable completion metadata and live activity. A completion callback is an advisory wake-up, not a durable delivery queue: read the paged feed, persist a cursor and make downstream work idempotent. Neither interface grants tool authority or publishes transcripts. Tutor has no runnable adapter/tests for these surfaces. See [shared context](advanced/agents-operator.md#shared-context-providers-documentation-only-in-tutor) and [completion-feed guidance](advanced/agents-operator.md#current-core-completion-feed).

### Generic Forge images (ordinary mods)

```js
await context.forge.images.status() // { available, reason? }
await context.forge.images.create({ prompt, idempotencyKey }) // { job, replayed }
await context.forge.jobs.read(jobId) // image job owned by this same mod
```

This image-only facade uses the **operator's saved Forge image selection**. Status reports whether it resolves to an available image model without revealing connection/model IDs. Status availability is not authorization or a guarantee of successful creation. No privileged declaration is needed.

Creation is asynchronous and may incur cost. Mods own product-level enablement and authorization UX. Require a non-empty prompt (at most 100,000 UTF-16 code units) and a stable **mod-local** idempotency key (at most 256 UTF-16 code units), with optional ordered saved `referenceImages: [{key,id,name}]` on current Core; Core namespaces that key by the trusted installed mod ID before paid dispatch. Persist logical request intent before submission and the returned job ID durably; reuse the same key for retries, including after reload or a lost receipt. Return promptly, then poll `jobs.read` in later requests, not to terminal completion inside the submitting HTTP route.

Core restricts reads to image jobs created by the same mod. Returned jobs contain bounded public status, timestamps, sanitized error code and artifact metadata with authenticated `previewUrl`. Use that URL for safe DOM-based previews, not raw HTML or public sharing. Credentials, storage references, prompts, model IDs, connection IDs, download URLs and another mod's jobs are not exposed. Same-mod ownership does not replace your product's per-record authorization.

Submitted jobs run to success or failure. This facade has **no cancellation, attachment delivery, downloads, non-image modes, provider selection, or Forge configuration mutation**. Aborting a browser request or disabling your product does not cancel submitted work.

See the [Forge image lesson and runnable scaffold](forge-images.md) for consent, durable idempotency, later polling and safe preview examples. The [public Forge image guide](https://docs.goblin-kingdom.com/burrow-tutor/forge-images/) explains the current interface and runnable scaffold.

### Optional mod-owned reference photos

Current Core also provides `context.forge.references.get(key)`, `put(key, {fileName, content})`, and `remove(key)`. Keys are nonblank, trimmed mod-local strings of at most 160 characters, without control characters. `content` is an original PNG/JPEG/WebP base64 data URL (at most 20 MiB decoded); Core validates the image and owns the bytes. Reads/writes return metadata with an opaque authenticated `contentUrl`, not raw bytes or a public share URL; absent/removed photos return `null`. Replacing a photo rotates its ID.

To illustrate with saved photos, pass an optional nonempty ordered `referenceImages: [{key, id, name}]` array to `forge.images.create`. Use the exact saved reference ID and a nonblank character name; do not pass raw image bytes, remote URLs, another mod's keys, or private storage references. Core resolves references for the trusted owning mod and binds the admitted photo identities to the image request. Persist the same ordered references with the prompt and stable key for retries. A missing or changed photo or an unsupported reference-image model must be surfaced, not silently downgraded to an unreferenced image or retried with a new paid key.

This capability remains image-only and uses the operator's saved Forge model. Reference photos go to that image provider, not to an isolated text-generation request. Own the product consent, reference-edit concurrency and data-retention policy. Feature-detect reference support when supporting older Core. Tutor's bundled scaffold is still **prompt-only**: its routes do not accept reference photos and its tests do not establish this newer integration. Implementing a reference-photo editor requires product code and separate verification.

## UI modules

UI is trusted browser ESM. Assets in declared UI directories can be publicly served; keep server code/secrets elsewhere. Scoped `api(path,init?)` prefixes the mod namespace.

Control exports `mountControl({modId,root,api})` and may return cleanup or `{unmount}`.

Settings section metadata supports `{id, label, layout?}`; `layout: 'form-inventory'` opts an imperative section into host-owned left overflow inventory/right primary editor placement (stacked below 640px available width). Unknown layouts retain legacy placement. Surface names describe ownership, not fixed columns. Optional `selectedAgentId` is passed to the mount; changes remount it. The inventory layout requires explicit section metadata; existing imperative modules keep their supplied surface ownership.

Settings exports lowercase-kebab `settingsSections` and `mountSettings({modId,runtimeScope,section,agents,primary,overflow,confirm,navigate,setDraft,api,fetchContent,accessApi,refreshAgents,saveAgentExecutionEnvironment})`. Surfaces expose `replace`, `replaceChildren`, and `clear`. The current imperative host supplies shared `confirm(options): Promise<boolean>`, `navigate(proceed)`, and `setDraft({dirty,busy,save,discard} | null)`. Drafts are one live save scope per mount; `save` returns true only after a successful commit and publication of a clean, not-busy state. The host unregisters drafts on disposal and prevents disposed confirmations/navigation from proceeding. Feature-detect all three helpers when the editor depends on them; Tutor’s Public 2026.12.29 Beginner form integrates the draft contract. From Public 2026.12.30, `sharedActions === true` tells imperative modules to omit local Save/Discard and suppress form-submit writes while continuing registration; clean sections may unmount and dirty/busy ones stay mounted across Settings navigation. Optional `createDraft?.()` creates independent slots with `setDraft` and `dispose`. Publish clean state before returning successful save; keep entity values in memory, unregister retired slots, and do not double-register. Standalone/older hosts retain local controls. Ordinary mods normally need only `section`, `primary`, and `api`. The current UI host also accepts optional module exports `settingsContribution` or `createSettingsContribution({api,accessApi,agents})` with `handleSettingsAction(actionId,values)` for Core-rendered Settings; treat the host implementation and Advanced example as the executable contract until this optional form is promoted into Backend's authoritative server docs.

Settings also receives `fetchContent(path, init?): Promise<Response>` for authenticated Core media URLs. It forces `GET` and accepts only `/api/` paths, rejecting backslashes, fragments, malformed percent-encoding and decoded dot/dotdot path segments. Unlike the mod-prefixed JSON `api`, use its Response as binary media, check `ok`, pass an abort signal and clean up object URLs. Feature-detect on older hosts. See [the Settings media guidance](advanced/ui-contributions.md#authenticated-media-in-settings).

Archive exports `mountArchive({modId,root,api,date,timeZone,filters,configureHeader?})`; `date` is `YYYY-MM-DD` or empty. Current Core calls a returned `update(context)` on date/timezone/filter changes, or remounts legacy modules without it. Return optional cleanup or `{unmount,update?}`. The optional `configureHeader` registers native search, participant and category controls when the host provides a shared header surface; `filters` contains `search`, `participantId` and `category`. Tutor’s example returns only `unmount` and does not implement these filters. The scoped `api` helper supports query strings for mod-owned cursor/date protocols.

## Lifecycle and compatibility

Flow: add Git source, refresh, install, explicitly enable, separately grant tools, then update/disable/uninstall. Fresh installs start disabled. Updates preserve enabled state. Active work can return busy. Disable removes live routes/tools. Uninstall removes code/catalog/grants but preserves settings, secrets, and mod-data.

Burrow has no manifest `apiVersion` or Core range yet. This page plus the reference mod define the current public contract. Breaking changes require coordinated Core docs/reference updates. Test against every release you claim to support.

## Release checklist

Validate route/tool input; trust only Core identity; never return/log secrets; honor supported cancellation (external-turn cancellation is cooperative; Forge and durable-generation jobs have no cancellation API); explicitly authorize agent dispatch and paid work; retain external-turn keys/turn IDs and Forge request keys/job IDs and poll later; clean up; test activation/auth/rejection/repeat/cleanup/UI; integration-test current Core; match manifest version to tag; publish an accepted tag; and verify install/enable/use/disable/update/uninstall in development.



## Native agent extensions

Current Core also exposes owner-scoped `agents.owned.list/create/read/update`, canonical `agents.owned.referenceImages` and mod-keyed `forge.references` CRUD; activation-only owner/shared `agents.context.register/registerShared`; and `agents.runs.onCompleted/list/activity`. See the [native capability lesson](advanced/native-agents.md) for exact closed flags, provider records, auth/ownership, advisory catch-up, transport activity semantics, runnable examples and tested limits. Ordinary directories default to panel-visible identities; `agents.list({includeHidden:true})` opts into hidden identities, not private profiles or authority. The standalone Settings selection example demonstrates current UI-host layout metadata and `setEntitySelector`, not a new server capability or permission.
