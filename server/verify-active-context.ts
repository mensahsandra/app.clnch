import {
  buildContextFromAttachment,
  buildContextFromUrlOrSession,
  extractFirstExternalUrl,
  getOverflowActionsForContext,
  resolveContextPillIdentity,
  stripUrlForUserContext,
} from '../src/utils/activeContext.ts';

let passed = 0;
let failed = 0;

function assert(cond: boolean, label: string, detail?: string) {
  if (cond) {
    console.log(`[PASS] ${label}`);
    passed += 1;
  } else {
    console.error(`[FAIL] ${label}${detail ? ` -> ${detail}` : ''}`);
    failed += 1;
  }
}

// 1. Screenshot without user context -> literally "Screenshot"
const bareShot = buildContextFromAttachment(
  { name: 'image.png', type: 'image/png', isPastedScreenshot: true, previewUrl: 'data:image/png;base64,abc' },
  ''
);
assert(
  resolveContextPillIdentity(bareShot).label === 'Screenshot',
  '1. Screenshot with no context displays "Screenshot"'
);

// 2. Screenshot with auto fallback prompt -> still literally "Screenshot"
const fallbackShot = buildContextFromAttachment(
  { name: 'Screenshot 2026-12-20.png', type: 'image/png', previewUrl: 'data:image/png;base64,abc' },
  'Analyze attached screenshot.'
);
assert(
  resolveContextPillIdentity(fallbackShot).label === 'Screenshot',
  '2. Screenshot with auto fallback prompt displays "Screenshot"'
);

// 3. Screenshot with explicit user context -> uses exact user context
const ctxShot = buildContextFromAttachment(
  { name: 'Screenshot 2026-12-20.png', type: 'image/png', previewUrl: 'data:image/png;base64,abc' },
  'Reference for the new dashboard layout.'
);
assert(
  resolveContextPillIdentity(ctxShot).label === 'Reference for the new dashboard layout.',
  '3. Screenshot with user context displays user-provided context'
);

// 4. Image with meaningful filename
const photo = buildContextFromAttachment(
  { name: 'team-retreat.jpg', type: 'image/jpeg', previewUrl: 'data:image/jpeg;base64,abc' },
  ''
);
assert(
  photo.type === 'image' && resolveContextPillIdentity(photo).label === 'team-retreat.jpg',
  '4. General image displays its filename when no user context is added'
);

// 5. PDF displays exact filename
const pdf = buildContextFromAttachment(
  { name: 'Silicon-Valley-Fellowship-Guide.pdf', type: 'application/pdf', previewUrl: 'data:application/pdf;base64,abc' },
  ''
);
assert(
  pdf.type === 'pdf' && resolveContextPillIdentity(pdf).label === 'Silicon-Valley-Fellowship-Guide.pdf',
  '5. PDF displays original PDF filename'
);

// 6. Document displays exact filename
const doc = buildContextFromAttachment(
  { name: 'statement-outline.md', type: 'text/markdown', textContent: '# Outline' },
  ''
);
assert(
  doc.type === 'document' && resolveContextPillIdentity(doc).label === 'statement-outline.md',
  '6. Document displays original filename'
);

// 7. Website URL displays readable domain
const webUrl = extractFirstExternalUrl('Check out https://www.siliconvalleyfellowship.com/faq please');
const webCtx = buildContextFromUrlOrSession({
  url: webUrl,
  userProvidedContext: stripUrlForUserContext('Check out https://www.siliconvalleyfellowship.com/faq please', webUrl),
});
assert(
  webCtx?.type === 'website' && resolveContextPillIdentity(webCtx).label === 'siliconvalleyfellowship.com',
  '7. Website pill displays clean readable domain'
);

// 8. Opportunity displays title
const oppCtx = buildContextFromUrlOrSession({
  url: 'https://fellows.example.org/apply',
  opportunity: {
    id: 'opp_1',
    title: 'Global Civic Fellows 2027',
    org: 'Civic Foundation',
    category: 'fellowship',
    urgency: 'Medium',
    status: 'saved',
    link: 'https://fellows.example.org/apply',
    description: 'Annual fellowship',
    requirements: [],
    daysLeft: 12,
  },
});
assert(
  oppCtx?.type === 'opportunity' && resolveContextPillIdentity(oppCtx).label === 'Global Civic Fellows 2027',
  '8. Opportunity pill displays opportunity title'
);

// 9. Social media post displays author
const postCtx = buildContextFromUrlOrSession({
  url: 'https://x.com/menterprise_af/status/123456',
  fallbackOrg: '@menterprise_af',
  contentUnderstanding: {
    category: 'article',
    isOpportunity: false,
    title: 'Fellowship post',
    organization: '@menterprise_af',
    summary: 'African founders, students and young professionals can apply',
    sourceUrl: 'https://x.com/menterprise_af/status/123456',
  },
});
assert(
  postCtx?.type === 'social_post' && resolveContextPillIdentity(postCtx).label === '@menterprise_af',
  '9. Social media post displays author'
);

// 10. Selected text displays concise representation
const selCtx = {
  id: 'sel_1',
  type: 'selected_text' as const,
  textContent: 'Eligibility requires at least two years of community work.',
};
assert(
  resolveContextPillIdentity(selCtx).label === 'Eligibility requires at least two years of community work.',
  '10. Selected text displays actual captured text'
);

// 11. Overflow actions are strictly content-type appropriate
const webOverflow = getOverflowActionsForContext(webCtx!, true).map((a) => a.id);
const shotOverflow = getOverflowActionsForContext(bareShot, true).map((a) => a.id);
const pdfOverflow = getOverflowActionsForContext(pdf, true).map((a) => a.id);
assert(
  webOverflow.includes('open_external') && webOverflow.includes('copy_link') && !webOverflow.includes('view_image'),
  '11a. Website overflow menu includes Open/Copy/Share and excludes image actions'
);
assert(
  shotOverflow.includes('view_image') && shotOverflow.includes('download') && !shotOverflow.includes('open_external'),
  '11b. Screenshot overflow menu includes View/Save image and excludes Open in browser'
);
assert(
  pdfOverflow.includes('open_external') && pdfOverflow.includes('download') && !pdfOverflow.includes('view_image'),
  '11c. PDF overflow menu includes Open/Download and excludes image actions'
);

console.log(`\nSummary: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
