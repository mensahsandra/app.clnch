/**
 * CLNCH Opportunity Memory, WhatsApp Conversation & Animated Plane Verification Suite
 *
 * Deterministic in-memory verification (no writes to production Supabase or Meta APIs).
 * Also prints example WhatsApp conversations produced directly by the live handler.
 */

import crypto from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  extractIncomingWhatsAppMessages,
  extractOpportunityImageProvenance,
  getWhatsAppConfigStatus,
  processIncomingWhatsAppMessage,
  verifyMetaWebhookSignature,
  type WhatsAppOutgoingMessage,
} from './whatsapp/memoryHandler.ts';
import {
  buildCleanOpportunitySummary,
  formatHonestDeadline,
  sanitizeSafeHttpUrl,
  shouldHighlightAwardAmount,
  VERIFICATION_STATUS_LABELS,
} from '../shared/opportunityMemory.ts';
import { detectClnchAcknowledgement } from '../src/components/ClnchAnimatedSignature.tsx';

type Row = Record<string, any>;

let passed = 0;
let failed = 0;

function assert(condition: boolean, label: string, detail?: string): void {
  if (condition) {
    console.log(`[PASS] ${label}`);
    passed += 1;
  } else {
    console.error(`[FAIL] ${label}${detail ? ` -> ${detail}` : ''}`);
    failed += 1;
  }
}

class InMemorySupabase {
  public tables: Record<string, Row[]> = {
    opportunities: [],
    opportunity_capture_events: [],
    whatsapp_links: [],
    whatsapp_webhook_events: [],
  };
  private seq = 1;

  client(): SupabaseClient {
    const db = this;
    return {
      from(tableName: string) {
        const table = db.tables[tableName] || (db.tables[tableName] = []);
        const filters: Array<(row: Row) => boolean> = [];
        let orderField: string | null = null;
        let orderAsc = true;
        let limitCount: number | null = null;
        let pendingInsert: Row | Row[] | null = null;
        let pendingUpdate: Row | null = null;

        const applySelect = () => {
          let rows = table.filter((r) => filters.every((f) => f(r)));
          if (orderField) {
            const key = orderField;
            rows = [...rows].sort((a, b) => {
              const av = String(a[key] ?? '');
              const bv = String(b[key] ?? '');
              return orderAsc ? av.localeCompare(bv) : bv.localeCompare(av);
            });
          }
          if (limitCount !== null) rows = rows.slice(0, limitCount);
          return rows.map((r) => ({ ...r }));
        };

        const runMutation = () => {
          if (pendingInsert) {
            const list = Array.isArray(pendingInsert) ? pendingInsert : [pendingInsert];
            const inserted: Row[] = [];
            for (const item of list) {
              if (
                tableName === 'whatsapp_webhook_events' &&
                table.some((r) => r.event_key === item.event_key)
              ) {
                return { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint' } };
              }
              const row: Row = {
                id: item.id || `${tableName}_${db.seq++}`,
                created_at: item.created_at || new Date().toISOString(),
                ...item,
              };
              table.push(row);
              inserted.push({ ...row });
            }
            return { data: Array.isArray(pendingInsert) ? inserted : inserted[0], error: null };
          }
          if (pendingUpdate) {
            const matched = table.filter((r) => filters.every((f) => f(r)));
            for (const r of matched) Object.assign(r, pendingUpdate);
            return { data: matched.map((r) => ({ ...r })), error: null };
          }
          return { data: applySelect(), error: null };
        };

        const builder: any = {
          select() {
            return builder;
          },
          eq(field: string, value: unknown) {
            filters.push((r) => r[field] === value);
            return builder;
          },
          order(field: string, opts?: { ascending?: boolean }) {
            orderField = field;
            orderAsc = opts?.ascending !== false;
            return builder;
          },
          limit(n: number) {
            limitCount = n;
            return builder;
          },
          insert(payload: Row | Row[]) {
            pendingInsert = payload;
            return builder;
          },
          update(payload: Row) {
            pendingUpdate = payload;
            return builder;
          },
          async maybeSingle() {
            const res = runMutation();
            if (res.error) return { data: null, error: res.error };
            const rows = Array.isArray(res.data) ? res.data : res.data ? [res.data] : [];
            return { data: rows[0] || null, error: null };
          },
          async single() {
            const res = runMutation();
            if (res.error) return { data: null, error: res.error };
            const rows = Array.isArray(res.data) ? res.data : res.data ? [res.data] : [];
            return { data: rows[0] || null, error: rows[0] ? null : { message: 'Not found' } };
          },
          then(resolve: any, reject: any) {
            return Promise.resolve(runMutation()).then(resolve, reject);
          },
        };
        return builder;
      },
    } as unknown as SupabaseClient;
  }
}

async function run(): Promise<void> {
  const db = new InMemorySupabase();
  const supabase = db.client();
  const sent: WhatsAppOutgoingMessage[] = [];

  // Configure sticker media id temporarily to confirm WhatsApp sticker envelope formatting
  const prevSticker = process.env.WHATSAPP_PLANE_STICKER_MEDIA_ID;
  const prevVideo = process.env.WHATSAPP_PLANE_VIDEO_MEDIA_ID;
  process.env.WHATSAPP_PLANE_STICKER_MEDIA_ID = 'media_plane_webp_test';
  delete process.env.WHATSAPP_PLANE_VIDEO_MEDIA_ID;

  db.tables.whatsapp_links.push(
    {
      id: 'link_a',
      user_id: 'user_a',
      whatsapp_phone_e164: '+233200000001',
      verified_at: new Date().toISOString(),
      pending_conversation_state: {},
    },
    {
      id: 'link_b',
      user_id: 'user_b',
      whatsapp_phone_e164: '+233200000002',
      verified_at: new Date().toISOString(),
      pending_conversation_state: {},
    }
  );

  // 1. Capture URL with original/OG promotional image
  const ogProvenance = extractOpportunityImageProvenance({
    ogTitle: 'Global Civic Fellows 2027',
    ogImage: 'https://fellows.example.org/banner.jpg',
  });
  assert(
    ogProvenance.imageOrigin === 'og_image' && ogProvenance.imageUrl === 'https://fellows.example.org/banner.jpg',
    '1. OG image provenance preserved cleanly'
  );

  const captureUrlRes = await processIncomingWhatsAppMessage(
    {
      id: 'wamid_1',
      from: '+233200000001',
      type: 'text',
      text: 'https://fellows.example.org/apply?utm_source=wa Need to ask Mariam about her reference letter',
    },
    {
      supabase,
      scrapeUrlFn: async () => ({
        title: 'Global Civic Fellows 2027',
        organization: 'Civic Foundation',
        category: 'fellowship',
        award_value: '$12,000 stipend',
        eligibility: 'Early-career builders globally',
        requirements: ['Short essay', 'One reference letter'],
        deadline: '2027-02-15',
        image_url: ogProvenance.imageUrl,
        image_origin: ogProvenance.imageOrigin,
      }),
      sendOutgoingFn: async (m) => {
        sent.push(m);
        return { ok: true };
      },
    }
  );

  const savedCivic = db.tables.opportunities.find((o) => o.source_domain === 'fellows.example.org');
  assert(
    captureUrlRes.status === 'processed' &&
      savedCivic?.image_origin === 'og_image' &&
      savedCivic?.original_capture_note === 'Need to ask Mariam about her reference letter' &&
      savedCivic?.user_notes === 'Need to ask Mariam about her reference letter',
    '1b. URL capture stores og_image provenance and exact personal note'
  );
  assert(
    captureUrlRes.envelopes.some((e) => e.kind === 'sticker' && e.mediaId === 'media_plane_webp_test'),
    '6a. WhatsApp animated WebP sticker envelope included selectively on Save'
  );

  // 2. Capture poster image without URL
  const posterRes = await processIncomingWhatsAppMessage(
    {
      id: 'wamid_2',
      from: '+233200000001',
      type: 'image',
      mediaId: 'wa_img_991',
      caption: 'Poster spotted on campus board',
    },
    { supabase }
  );
  const savedPoster = db.tables.opportunities.find((o) => o.image_storage_path === 'user_a/whatsapp/wa_img_991');
  assert(
    posterRes.status === 'processed' &&
      savedPoster?.image_origin === 'captured_image' &&
      savedPoster?.original_capture_note === 'Poster spotted on campus board',
    '2. Poster image without URL saved with captured_image provenance'
  );

  // 3 & 4 & 5. Forwarded message with exact note, no image (fallback_category), and no published deadline
  const noImgRes = await processIncomingWhatsAppMessage(
    {
      id: 'wamid_3',
      from: '+233200000001',
      type: 'text',
      text: 'https://builders.example.net/cohort Great fit for my portfolio',
    },
    {
      supabase,
      scrapeUrlFn: async () => ({
        title: 'Product Builders Cohort',
        organization: 'Builders Collective',
        category: 'programme',
      }),
    }
  );
  const savedCohort = db.tables.opportunities.find((o) => o.source_domain === 'builders.example.net');
  const dlCheck = formatHonestDeadline(undefined, undefined);
  assert(
    noImgRes.status === 'processed' &&
      savedCohort?.image_origin === 'fallback_category' &&
      !savedCohort?.image_url &&
      savedCohort?.original_capture_note === 'Great fit for my portfolio',
    '3 & 4. Source without image uses fallback_category and never invents an image'
  );
  assert(
    dlCheck.isMissing &&
      savedCohort?.deadline_text === 'Not stated by source' &&
      savedCohort?.memory_state === 'needs_checking' &&
      noImgRes.replies[0].body.includes('Not stated by source'),
    '5. Missing deadline stays honestly "Not stated by source"'
  );

  // 6. Retrieve opportunity from WhatsApp
  const lookupRes = await processIncomingWhatsAppMessage(
    {
      id: 'wamid_4',
      from: '+233200000001',
      type: 'text',
      text: 'global civic',
    },
    { supabase }
  );
  const lookupBody = lookupRes.replies[0]?.body || '';
  assert(
    lookupRes.status === 'processed' &&
      lookupBody.includes('Found it.') &&
      lookupBody.includes('Your why') &&
      lookupRes.replies[0].buttons.length === 3,
    '6. WhatsApp retrieval returns 4-beat memory message with "Your why" and 3 buttons'
  );

  // 7. Retrieve WhatsApp-captured opportunity from shared canonical record
  const sharedById = db.tables.opportunities.find((o) => o.id === savedCivic!.id && o.user_id === 'user_a');
  assert(
    Boolean(sharedById && sharedById.capture_channel === 'whatsapp' && sharedById.source_url_normalized),
    '7. Same canonical opportunity row backs both Web and WhatsApp'
  );

  // 8. Confirm match (looks_right)
  const confirmRes = await processIncomingWhatsAppMessage(
    {
      id: 'wamid_5',
      from: '+233200000001',
      type: 'interactive',
      buttonReplyId: `looks_right:${savedCivic!.id}`,
      buttonReplyTitle: "That's it",
    },
    { supabase }
  );
  const confirmedEvent = db.tables.opportunity_capture_events.find(
    (e) => e.opportunity_id === savedCivic!.id && e.event_type === 'confirmed_match'
  );
  assert(
    confirmRes.replies[0]?.body.includes("Locked in. I'll keep that thread.") && Boolean(confirmedEvent),
    '8. Confirm match logs confirmed_match event and replies honestly'
  );

  // 9. Reject match (not_that_one) excludes record from next lookup
  const rejectRes = await processIncomingWhatsAppMessage(
    {
      id: 'wamid_6',
      from: '+233200000001',
      type: 'interactive',
      buttonReplyId: `not_that_one:${savedCivic!.id}`,
      buttonReplyTitle: 'Not that one',
    },
    { supabase }
  );
  const rejectedLookup = await processIncomingWhatsAppMessage(
    {
      id: 'wamid_7',
      from: '+233200000001',
      type: 'text',
      text: 'global civic',
    },
    { supabase }
  );
  assert(
    rejectRes.replies[0]?.body.includes('Got it, not that one.') &&
      !rejectedLookup.replies[0]?.body.includes('Found it.'),
    '9. Reject match excludes record and never guesses the rejected item again'
  );

  // 10. Copy clean summary (zero emojis)
  const copyRes = await processIncomingWhatsAppMessage(
    {
      id: 'wamid_8',
      from: '+233200000001',
      type: 'interactive',
      buttonReplyId: `copy_summary:${savedCivic!.id}`,
      buttonReplyTitle: 'Copy summary',
    },
    { supabase }
  );
  const cleanText = copyRes.envelopes[copyRes.envelopes.length - 1]?.text || '';
  const summaryHelperText = buildCleanOpportunitySummary({
    id: savedCivic!.id,
    title: savedCivic!.title,
    organization: savedCivic!.organization,
    category: savedCivic!.category,
    status: savedCivic!.status,
    sourceUrl: savedCivic!.link,
    userNotes: savedCivic!.user_notes,
  });
  assert(
    cleanText.includes('Global Civic Fellows 2027') &&
      !cleanText.includes('🌸') &&
      !summaryHelperText.includes('🌸'),
    '10. Copy summary returns clean zero-emoji text'
  );

  // 11. Edit note preserves original_capture_note
  await processIncomingWhatsAppMessage(
    {
      id: 'wamid_9',
      from: '+233200000001',
      type: 'interactive',
      buttonReplyId: `edit_note:${savedCivic!.id}`,
      buttonReplyTitle: 'Edit my note',
    },
    { supabase }
  );
  const editRes = await processIncomingWhatsAppMessage(
    {
      id: 'wamid_10',
      from: '+233200000001',
      type: 'text',
      text: 'Drafted essay outline, waiting on Mariam',
    },
    { supabase }
  );
  const afterEdit = db.tables.opportunities.find((o) => o.id === savedCivic!.id);
  assert(
    editRes.status === 'processed' &&
      afterEdit?.user_notes === 'Drafted essay outline, waiting on Mariam' &&
      afterEdit?.original_capture_note === 'Need to ask Mariam about her reference letter',
    '11. Edit note updates user_notes while preserving original_capture_note verbatim'
  );

  // 12. Prevent cross-user access & unlinked phone access
  const unlinkedRes = await processIncomingWhatsAppMessage(
    {
      id: 'wamid_11',
      from: '+233299999999',
      type: 'text',
      text: 'global civic',
    },
    { supabase }
  );
  const userBLookup = await processIncomingWhatsAppMessage(
    {
      id: 'wamid_12',
      from: '+233200000002',
      type: 'text',
      text: 'global civic',
    },
    { supabase }
  );
  assert(
    unlinkedRes.status === 'unlinked' &&
      userBLookup.replies[0]?.body.includes("I don't have that saved."),
    '12. Unlinked phones and other users cannot read User A opportunities'
  );

  // 13. Duplicate webhook delivery idempotency
  const countBefore = db.tables.opportunities.length;
  const dupRes = await processIncomingWhatsAppMessage(
    {
      id: 'wamid_1',
      from: '+233200000001',
      type: 'text',
      text: 'https://fellows.example.org/apply Need to ask Mariam about her reference letter',
    },
    { supabase }
  );
  assert(
    dupRes.status === 'duplicate' && db.tables.opportunities.length === countBefore,
    '13. Duplicate webhook event_key is rejected without creating duplicate records'
  );

  // 14. Unverified facts never labeled "Verified", HMAC signature check, safe URLs, award emphasis, plane signature detector
  assert(
    savedCivic?.verification_status !== 'verified' &&
      savedCohort?.verification_status !== 'verified' &&
      VERIFICATION_STATUS_LABELS.details_extracted !== 'Verified',
    '14a. Retrieval/extraction never labels unverified facts as "Verified"'
  );

  const testSecret = 'whsec_test_secret_123';
  const rawPayload = Buffer.from(JSON.stringify({ object: 'whatsapp_business_account' }));
  const validSig = 'sha256=' + crypto.createHmac('sha256', testSecret).update(rawPayload).digest('hex');
  assert(
    verifyMetaWebhookSignature(rawPayload, validSig, testSecret).valid === true &&
      verifyMetaWebhookSignature(rawPayload, 'sha256=deadbeef', testSecret).valid === false &&
      verifyMetaWebhookSignature(rawPayload, undefined, testSecret).valid === false,
    '14b. Meta webhook HMAC-SHA256 verification accepts valid signatures and rejects forged/missing ones'
  );

  assert(
    sanitizeSafeHttpUrl('javascript:alert(1)') === null &&
      sanitizeSafeHttpUrl('https://fellows.example.org/banner.jpg') === 'https://fellows.example.org/banner.jpg',
    '14c. Image and source URL sanitizer blocks unsafe schemes'
  );

  assert(
    shouldHighlightAwardAmount('scholarship', '$12,000 stipend') === true &&
      shouldHighlightAwardAmount('job', undefined) === false,
    '14d. Award amount emphasis applies only where relevant'
  );

  const parsedIncoming = extractIncomingWhatsAppMessages({
    entry: [
      {
        changes: [
          {
            value: {
              messages: [{ id: 'm1', from: '233200000001', type: 'text', text: { body: 'hi' } }],
            },
          },
        ],
      },
    ],
  });
  assert(parsedIncoming.length === 1 && parsedIncoming[0].id === 'm1', '14e. Incoming Meta webhook payload parses cleanly');

  const allReplies = [
    ...captureUrlRes.replies,
    ...posterRes.replies,
    ...noImgRes.replies,
    ...lookupRes.replies,
    ...confirmRes.replies,
    ...rejectRes.replies,
    ...copyRes.replies,
    ...editRes.replies,
    ...unlinkedRes.replies,
    ...userBLookup.replies,
  ];
  assert(
    allReplies.every((r) => !r.body.includes('🌸')),
    '14f. Zero flower emojis in any CLNCH WhatsApp reply'
  );

  assert(
    detectClnchAcknowledgement('Saved.\nGlobal Civic Fellows') === true &&
      detectClnchAcknowledgement('Found it.\nGlobal Civic Fellows') === true &&
      detectClnchAcknowledgement('Here is a list of three paragraphs explaining essays.') === false,
    '14g. Animated paper-plane acknowledgement detector fires selectively'
  );

  // Also test video fallback envelope when sticker id is absent
  delete process.env.WHATSAPP_PLANE_STICKER_MEDIA_ID;
  process.env.WHATSAPP_PLANE_VIDEO_MEDIA_ID = 'media_plane_mp4_test';
  const cfgFallback = getWhatsAppConfigStatus();
  assert(
    cfgFallback.deliveryFormat === 'looping_mp4_fallback',
    '14h. WhatsApp delivery config falls back cleanly to looping MP4 when sticker media ID is unset'
  );

  if (prevSticker !== undefined) process.env.WHATSAPP_PLANE_STICKER_MEDIA_ID = prevSticker;
  else delete process.env.WHATSAPP_PLANE_STICKER_MEDIA_ID;
  if (prevVideo !== undefined) process.env.WHATSAPP_PLANE_VIDEO_MEDIA_ID = prevVideo;
  else delete process.env.WHATSAPP_PLANE_VIDEO_MEDIA_ID;

  console.log('\n--- SAMPLE WHATSAPP CONVERSATIONS (HANDLER OUTPUT) ---');
  console.log('\n[Capture Reply]\n' + captureUrlRes.replies[0]?.body);
  console.log('\n[Retrieval Reply]\n' + lookupRes.replies[0]?.body);
  console.log('\n[Buttons]\n' + lookupRes.replies[0]?.buttons.map((b) => `- ${b.title} (${b.id})`).join('\n'));
  console.log('\n[Clean Copy Summary]\n' + cleanText);

  console.log(`\nSummary: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
