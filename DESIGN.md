# CLNCH — Product & Interface Design Specification
Make the web make sense. From fragmented information to usable context and next steps.

## Implementation Instruction for Google AI Studio
Use this document as the design and product-behaviour specification for the existing CLNCH application.

This is an iteration of the current product, not a rebuild. Inspect the existing code and preserve working functionality, data models, routes, agent behaviour, and integrations unless a change is explicitly required below. Make the smallest coherent set of changes needed to align the interface and behaviour with this specification.

Priorities:
1. Preserve the existing CLNCH product and architecture.
2. Refine the sidebar, Home dashboard, capture modal, visual tokens, and conversation experience.
3. Expand the product framing beyond opportunity discovery to broader web-context understanding while retaining opportunity workflows.
4. Add voice interaction inside individual conversations as a supported interaction mode, using available audio capabilities. If a required backend or audio service does not exist, implement the UI states and clearly isolate the missing integration rather than pretending it works.
5. Do not remove existing features merely to imitate Perplexity.
6. Do not introduce placeholder buttons that appear functional but have no action. Where a capability is not implemented, make that explicit or leave it out of the active UI.
7. Do not expose internal processing states, raw tool names, extraction-engine names, or implementation details in user-facing labels.
8. After implementation, report which files changed, what was implemented, and any functionality that still needs an integration or backend.

Use Perplexity as a reference for compact navigation, clear sidebar grouping, restrained surfaces, and a prominent input field. Do not copy its branding or force its teal palette onto CLNCH. CLNCH retains its own identity and user-selectable accent colours.

---

## 1. Product Vision & Core Philosophy
CLNCH is a personal web-context and action workspace that helps people understand, connect, remember, and act on information they encounter across the internet.

Information is scattered across websites, social posts, documents, messages, forms, and other platforms. CLNCH reduces the effort required to make sense of this information and continue from where the user left off.

CLNCH can receive URLs, screenshots, text, documents, questions, and other user-provided context. It identifies what the content represents, understands the user's intent, and helps turn fragmented information into useful context and actionable next steps.

The product supports research, content interpretation, opportunity discovery, document preparation, application workflows, and follow-up reminders. Opportunity management remains an important use case, but it is not the limit of CLNCH.

### Core principle: CLNCH MUST UNDERSTAND BEFORE IT RECOMMENDS.

Every incoming link, image, document, message, or question is initial context, not an assumed task. CLNCH must distinguish the content type from the user's intent before recommending an action.

CLNCH should help users recover relevant context, understand what matters, preserve useful information, and continue their work without repeatedly reconstructing what they saw or intended to do.

Users remain in control. CLNCH may explain, organise, recommend, prepare, and remind. Consequential actions require explicit approval through the existing Human Review Gate.

Internal processing states (including INQUIRY, ASSESS, PREPARE, and TOOL EXECUTION), raw tool names, and implementation details must never leak into user-facing controls, titles, or status indicators.

### Core interaction loop
Encounter → Understand → Remember → Continue → Act.

CLNCH should support the loop without forcing every interaction into an opportunity workflow.

---

## 2. Visual Design Constitution & Theme Tokens
### Visual direction
Use a warm, quiet, editorial workspace inspired by the compactness and clarity of Perplexity's navigation. The result should feel like a useful personal work surface, not a generic SaaS dashboard.

Keep the existing CLNCH cream background, charcoal text, subtle borders, and burnt-orange brand accent. Use whitespace, typography, grouping, and restrained colour to establish hierarchy.

Avoid dark-purple or neon-heavy palettes, generic gradients, glassmorphism, decorative AI imagery, and unnecessary shadows.

### Base palette
Preserve existing theme tokens and support light/dark themes where already implemented.
- `--color-cream`: `#FDFBF7` — default light page canvas.
- `--color-card-white`: `#FFFFFF` — card surface in the default theme.
- `--color-card-border`: `#EBE8E2` — subtle borders.
- `--color-charcoal`: `#222222` — primary text.
- `--color-slate`: `#666666` — secondary text.
- `--color-cream-fill`: `#F5F2ED` — soft fills and selected neutral surfaces.
- `--color-burnt-orange`: `#F47316` — default CLNCH accent.

Preserve the existing Forest and Clay theme variants and their established tokens. Do not silently replace the existing theme system with Perplexity's palette.

### Accent colour personalisation
Burnt orange (`#F47316`) remains the default CLNCH accent. Users may choose an alternative accent colour in Settings.

Initial accent options include:
- Burnt orange — `#F47316`
- Forest green — `#46745B`
- Deep teal — `#16777A`
- Blue — `#426DB5`
- Rose — `#B65F6A`

Use a shared theme token for the selected accent (`--color-accent` / `--color-burnt-orange`) instead of hardcoding the default orange into individual components. The chosen accent may be used for active navigation, focus rings, selected controls, selected tabs, and restrained interactive emphasis.

Accent selection changes interactive emphasis, not the entire visual identity. The cream canvas, neutral surfaces, text colours, and subtle borders remain the foundation.

Maintain accessible contrast and visible focus states. Semantic colours for errors, warnings, and success must remain distinct from the user's decorative accent selection. Do not apply the accent to every icon, label, or surface.

If accent selection already exists, preserve and connect it to these tokens rather than implementing a second settings mechanism.

### Typography
Use Inter, system UI, or the application's existing equivalent. Prefer regular and medium weights for navigation and general UI. Use stronger weights selectively for headings and primary emphasis; do not make every label bold.

Suggested scale:
- Caption: 11–12px.
- Secondary UI labels: 13–14px.
- Body: 14–16px with comfortable line-height.
- Main headings: use the existing scale, with clear but restrained hierarchy.

### Spacing, borders, and surfaces
- Base spacing unit: 4px.
- Common gaps: 4, 8, 12, 16, 24, and 32px.
- Keep navigation compact and consistent.
- Use subtle 1px borders where separation is needed.
- Use approximately 12px radius for inputs and compact controls, 12–16px for cards, and pill shapes for chips.
- Use low elevation. Shadows should be subtle and used only where they clarify a floating or raised element.
- Avoid decorative gradients, blur effects, and unnecessary layers.

Perplexity's visual language is a reference for restraint and layout clarity, not a requirement to use its exact colours, typography weights, or dimensions.

---

## 3. Application Layout & Navigation
CLNCH uses a compact, collapsible left sidebar and a central workspace. Preserve the existing responsive behaviour and avoid a broad structural rewrite.

### Sidebar structure
#### Brand area
- Display the CLNCH mark and name at the top-left.
- Include a control to collapse or expand the sidebar.
- Keep the brand area compact and visually distinct from navigation.

#### Primary navigation
1. **Home** — main dashboard and starting point for new interactions, suggested actions, and recent activity.
2. **Found** — saved and discovered opportunities the user wants to revisit.
3. **Discover** — explore opportunities, programmes, and other relevant information.
4. **Chats** — previous conversations and the ability to continue their associated context.
5. **Docs** — saved documents, research materials, and drafts.

#### Workspace
- **Workflows** — repeatable tasks and ongoing workflows.
- **Get Extensions** — discover or manage supported extensions and integrations.

#### Bottom navigation
- **Get Help**.
- **Settings**.
- **User profile and account menu**.

Use compact monochrome icons, short labels, consistent alignment, and restrained spacing. Section labels such as “Workspace” should be small and muted, without heavy dividers or decorative treatments. The active navigation item uses the currently selected accent colour with sufficient contrast.

The sidebar must support collapsed and expanded states without losing access to its destinations. On narrow screens, adapt the navigation to preserve useful space for the main content.

### Home and New are different concepts
Home is a destination: the main dashboard.
New is an action: starting or capturing something. CLNCH already has a persistent floating `+` action, so do not add a duplicate “New” item to the sidebar.

Keep Chats as the current label because the destination is specifically for conversations. Consider renaming it to History only if it later expands to include a broader history of non-chat activity.

### Home dashboard
Home is the main landing destination, not a separate conversation-history page.

It should provide:
- A prominent input field for open-ended questions and context.
- Suggested prompts or starting points where useful.
- Shortcuts to relevant opportunities, saved materials, or ongoing work.
- Recent activity or conversations when useful.

Keep the input near the top of the central workspace. Suggestions should appear beneath it and remain secondary to the input. Avoid overcrowding the dashboard with cards or duplicate navigation.

The Home input and floating capture action serve related but distinct purposes:
- The Home input supports open-ended questions, exploration, and conversation.
- The floating `+` action provides quick capture through Link, Text, and Screenshot.

Both routes must lead into CLNCH's context-understanding flow. Neither should automatically assume that all incoming content is an opportunity.

### Conversation workspace
A conversation is a continuing workspace, not merely a transcript. It may contain messages, captured content, sources, research, documents, drafts, reminders, and other relevant context.

Keep the existing central chat timeline, contextual action suggestions, persistent context bar, live web preview, and resizable Context Drawer/Artifacts Panel. These surfaces support the product's workflow and should not be removed to imitate another product's layout.

### Context Drawer / Artifacts Panel
Preserve the existing draggable/resizable panel:
- Default width: 320px.
- Minimum width: 260px.
- Maximum width: 520px.

Keep the existing context and artifact presentation, resize behaviour, and relationship to the main conversation. Ensure the panel does not unnecessarily obscure the conversation or become unusable on smaller screens.

---

## 4. New Capture: Bring Something into CLNCH
CLNCH already has a persistent floating `+` button. Retain it as the primary quick-capture entry point.

When selected, open a modal titled:
> **Bring something into CLNCH**

Subtitle:
> **Bring in content to understand, organise, or act on.**

The modal must offer three capture methods:
- **Link**
- **Text**
- **Screenshot**

These are input methods, not content categories. Do not label the entire experience “Fast-Capture New Opportunity,” because that assumes the content is an opportunity before CLNCH has understood it.

### Capture behaviour
- **Link**: accept a URL and retrieve the page where supported.
- **Text**: accept pasted text, a message, a question, an excerpt, or other user-provided content.
- **Screenshot**: allow the user to provide a screenshot or image for interpretation where image processing is supported.

CLNCH should infer the content type from the captured content and understand the user's intent. Optional category hints may be offered when useful, but they must not override the content or force an incorrect classification.

The capture flow must support general web content, articles, policies, forms, research, messages, questions, and opportunities. It must not require the user to classify everything as a job, scholarship, fellowship, grant, accelerator, or other opportunity before continuing.

After capture, CLNCH should provide a natural response that explains what it understands and offers relevant next steps. It may ask a clarifying question when the user's intent is unclear.

Do not expose raw internal terms such as “Run Extraction Engine” in the interface. Use natural user-facing labels such as “Continue,” “Review content,” or another action appropriate to the actual stage.

The floating action should remain visually distinct and accessible, using the selected accent colour. It must not overlap important content or obscure other controls.

---

## 5. System Architecture & Intelligence Pipeline
Preserve the existing agent architecture and integrate the broader product direction without replacing the current pipeline.

### Existing pipeline
`User Input / URL / Text` → `Agent Orchestrator (server/agent/agent.ts, ClnchAgent)` → `Content Retrieval or Input Processing` → `Decision Policy Boundary (Jev)` → `Inquiry Context Synthesis` → `Human Review Gate when required` → `Frontend conversation timeline, contextual action suggestions, artifact surface, and web preview`.

### Retrieval and understanding
- For URLs, use the existing retrieval process (`retrieve_web`, including `scrapeUrl` and sanitisation) where supported.
- For text and questions, process the provided input directly.
- For screenshots and documents, use available parsing or multimodal capabilities. If the required processing is not implemented, handle it gracefully and do not pretend to have extracted information.
- Classify content separately from user intent.
- Generate a natural conversation title and initial response without exposing raw URLs or internal processing states as the title.
- Generate contextual suggestions based on what the content is and what the user appears to want.
- Produce relevant artifacts in the existing categories: Sources, Research, Documents, and Drafts.

### Decision policy boundary
The policy boundary should determine:
- What kind of content the user provided.
- Whether it represents an actionable opportunity.
- What the user's likely intent is.
- Whether a clarifying question is needed.
- Which actions are appropriate.
- Whether an action requires explicit human approval.

Do not infer that an opportunity exists solely because a URL was provided. Do not fabricate missing facts, metadata, eligibility requirements, deadlines, or claims of verification.

### Human review gate
Retain the existing Human Review Gate for consequential actions. Read-only retrieval, summarisation, and preliminary analysis may proceed autonomously where supported. Changes to application status, external submissions, form submissions, and external communications require explicit approval according to the existing safety rules.

---

## 6. Content Taxonomy & Intent
Preserve the existing taxonomy and extend it only when implementation requires additional supported content types.

Existing content types:
- `portfolio`
- `research_paper`
- `company`
- `article`
- `contact_page`
- `form`
- `terms_policy`
- `job`
- `scholarship`
- `fellowship`
- `grant`
- `accelerator`
- `webpage`

Opportunity classification remains true for:
- `job`
- `scholarship`
- `fellowship`
- `grant`
- `accelerator`

Other listed types are not automatically opportunities.

A content type describes what the content is. Intent describes what the user wants to do with it. Keep these separate.

Examples:
- A terms page may be provided for explanation, not opportunity discovery.
- An article may be provided for summarisation, research, fact-checking, or saving.
- A form may be provided for understanding requirements or preparing information, not automatically submitting it.
- A job or scholarship may be saved, evaluated, compared, or prepared for; it must not automatically trigger an application submission.

Use contextual actions appropriate to the content and intent. Ask for clarification when intent cannot be reasonably determined.

---

## 7. Artifacts & Context
Preserve the existing artifact model and categories:
- `sources`
- `research`
- `documents`
- `drafts`

Preserve existing fields:
- `id`
- `category`
- `title`
- optional `summary`
- optional `content`
- optional `url`
- optional `mimeType`
- `createdAt`
- `metadata`

Artifacts should remain connected to the conversation or task that produced them. The user should be able to return to relevant context instead of reconstructing it manually.

Do not create duplicate artifacts for the same content without a reason. Use clear titles and natural summaries. Preserve provenance where possible so users can distinguish source material from CLNCH-generated summaries, interpretations, and drafts.

Docs provides access to saved document-oriented materials. The Context Drawer/Artifacts Panel displays relevant materials associated with the current conversation. These are related surfaces, but they do not need to be identical destinations.

---

## 8. Live Web Preview
Preserve the existing live web preview functionality.

### Overview card
Where available, show:
- Favicon, using the existing Google S2 approach.
- Domain badge.
- Verified-source indicator only when verification is actually supported.
- Page title.
- Summary.
- Key highlights or relevant badges.
- A Visit Site action.

Do not display a “verified” label unless the relevant source or claim has actually been verified.

### Interactive preview
Retain the existing sandboxed iframe approach and current permissions where appropriate:
`allow-scripts allow-same-origin allow-forms allow-popups`

Some websites block embedding. When the preview is unavailable, show a clear fallback with the source title, domain, summary where available, and an action to open the original site.

Do not imply that CLNCH can interact with or read every website. Respect browser security, website restrictions, and available permissions.

---

## 9. Voice & Audio Interaction
Voice is an interaction mode inside an individual CLNCH conversation, not a separate destination in the sidebar.

Users should be able to interact through text or voice and continue in the same conversation. Voice interactions must retain relevant conversation context and follow the same understanding, privacy, and approval rules as text interactions.

### Conversation composer
Where supported, the existing composer should provide:
- Text input.
- A microphone control to start voice input.
- A clear send/stop control appropriate to the current state.
- Existing attachment and content-capture capabilities.

Voice must be integrated into the existing conversation experience, not implemented as an unrelated voice-only workspace.

### Live voice indicator
When the user activates voice input, show a clear visual indication that CLNCH is listening or recording. Where supported, display a subtle live waveform, audio-level indicator, or similar visualisation that responds to actual microphone input.

The visualisation must reflect real input or audio-processing state. Never animate a waveform as if the application were listening when the microphone is inactive.

Support clear UI states for:
- Idle.
- Listening or recording.
- Processing.
- Transcription available.
- CLNCH responding with audio.
- Paused or stopped.
- Error or unavailable.

Provide an obvious way to stop or cancel voice input. Handle microphone permission denial, unavailable audio services, and recording errors with clear, non-technical feedback.

### Voice in the conversation timeline
Voice interactions remain in the same conversation timeline as text messages.
- Where transcription is available, display the user's recognised words as a message or expandable transcript.
- Show CLNCH's reply in the same thread.
- Where spoken output is supported, provide an audio playback control associated with the relevant reply.
- A temporary waveform or listening indicator may appear while voice input is active.
- After the interaction, preserve the useful message and transcript in the conversation rather than leaving an unexplained animation.
- Users can continue typing, speak another message, review previous turns, and resume the conversation without losing context.

### Voice privacy and safety
- Voice input begins only after the user explicitly activates it.
- Clearly indicate when the microphone is active.
- Never imply that CLNCH is continuously listening when it is not.
- Do not claim a transcript is exact when speech recognition is uncertain.
- Apply the application's privacy and retention rules to voice-derived content.
- Treat transcribed content like other user-provided input.
- Consequential actions still require explicit user approval.

Implement real audio capture, transcription, live visualisation, and audio playback only when the relevant browser and backend capabilities are available. If they are not available, do not simulate a working voice service. Keep the interface honest about what is supported.

---

## 10. Safety, Privacy & Human Approval
Preserve the existing safety model.
- Read-only retrieval, summarisation, and preliminary eligibility analysis may proceed autonomously where supported.
- CLNCH must not fabricate content, metadata, sources, deadlines, eligibility details, verification status, or outcomes.
- Consequential status changes, including `prepareAction` transitions to `in_progress` or `filed`, require explicit approval through the existing `HumanApprovalModal`.
- Form submissions, external communications, and other consequential external actions require explicit approval.
- Content interpretation and recommendations must distinguish confirmed information from inference or uncertainty.
- User-provided content must not automatically authorise external actions.
- Voice input must follow the same safety and approval requirements as text input.
- Clearly distinguish a prepared draft from a submitted application or completed external action.

Use natural language for user-facing statuses and controls. Internal state names may remain in the implementation but must not appear in the user interface.

---

## 11. Interaction & Accessibility Requirements
- Navigation controls must have clear labels and visible active states.
- Icon-only controls must provide accessible names or tooltips.
- Keyboard focus must be visible.
- Inputs must remain readable and usable at different viewport sizes.
- Modals must support clear close and cancel actions.
- Do not rely on colour alone to communicate state.
- Respect reduced-motion preferences for animated indicators.
- Voice visualisations must not distract from reading or conversation content.
- Do not use decorative animations to imply processing or listening that is not actually occurring.
- Keep empty, loading, error, and unsupported states clear and useful.
- Preserve user input when a recoverable error occurs.

---

## 12. Implementation Boundaries
This document specifies the intended product and interface. It does not authorise a full rewrite.

When implementing:
1. Inspect the existing project structure and identify the current components for the sidebar, Home, floating capture button, capture modal, conversation composer, chat timeline, theme settings, and context/artifacts panel.
2. Reuse existing components and services wherever possible.
3. Keep existing routes, data structures, taxonomy, agent pipeline, retrieval behaviour, and human approval controls unless a change is explicitly required.
4. Implement the revised sidebar grouping and labels without duplicating the existing floating capture action.
5. Update the capture modal copy and behaviour so it accepts Link, Text, and Screenshot without assuming the input is an opportunity.
6. Add configurable accent tokens without breaking the existing theme variants.
7. Integrate voice into the existing conversation experience. Do not create a separate voice section in the sidebar.
8. Ensure every active control has a real action and accurate state.
9. Do not delete working features to achieve visual similarity to Perplexity.
10. After changes, check desktop and narrow-screen layouts, sidebar collapsed/expanded states, capture flows, conversation continuity, theme selection, and voice states.

The result should feel like a more coherent version of the existing CLNCH: compact and easy to navigate, with a prominent input, a persistent quick-capture action, a useful conversation workspace, configurable accent colours, and room to grow beyond opportunity discovery.
