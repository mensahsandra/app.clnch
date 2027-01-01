# Application material review

PR-style review for tailored CVs and cover letters. A draft is never final until the user accepts it.

Inspired by the inspectable tailoring flow in [MadsLorentzen/ai-job-search](https://github.com/MadsLorentzen/ai-job-search). CLNCH does not copy that project. The difference here is a stored provenance map, a needs-input list, and a review gate before anything is treated as final.

## Design

- Inputs: profile, confirmed memories, opportunity record, accepted evaluation, user reason, optional notes, and a base CV from parsed CV text or the profile.
- Generation may call the existing `server/llm` provider interface. Unsupported bullets are removed from the document and listed under needs your input.
- Preview: HTML preview plus `.tex` download. `LATEX_COMPILE` defaults to `off` because a sandboxed TeX install is not available here. Set `LATEX_COMPILE=tectonic` only after a sandboxed compiler is added.
- Accept / Request changes / Reject. Accepting a CV may suggest tracker status `Started`, but the existing evidence-required status flow still has to confirm it.
- No auto-apply and no portal login.

## Flow

```mermaid
flowchart TD
  drawer[Tracker drawer] --> draft[Draft CV / cover letter]
  draft --> gen[POST /api/applications/generate]
  gen --> pending[Revision stored as pending]
  pending --> review[Side-by-side diff + provenance]
  review --> accept{User decision}
  accept -->|Accept| final[Material accepted]
  accept -->|Request changes| regen[Regenerate with comment]
  accept -->|Reject| rejected[Material rejected]
  final --> suggest[Suggest Started; user confirms separately]
```

## Schema

Migration: `supabase/migrations/20270101000000_021_application_materials.sql`

- `application_materials`
- `application_material_revisions`

## Env

```
LLM_PROVIDER=xai
LLM_FALLBACK=gemini
XAI_API_KEY=
XAI_MODEL=grok-4.7
GEMINI_API_KEY=
LATEX_COMPILE=off
```

## Portal questions

A later starter can fetch a public application page the user pastes, using the existing web retrieval router. No credentials, no portal login, no stored passwords. Extracted questions and draft answers would enter this same review gate. This PR documents that path and does not automate login.

## Limitations

- No live model call was required for the tests; mocked providers were used.
- PDF compile is off.
- Example review UI uses labelled EXAMPLE data.
