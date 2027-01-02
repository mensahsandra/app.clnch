export interface IncomingShare {
  content: string;
  source: 'share' | 'clipboard' | 'manual';
  sourceUrl: string | null;
  capturedAt: string;
  imageName: string | null;
  looksLikeOpportunity: boolean;
}

const URL_RE = /\bhttps?:\/\/[^\s<>"']+/i;
const OPPORTUNITY_RE =
  /\b(scholarship|grant|fellowship|internship|job|opportunity|hiring|apply|deadline)\b/i;

export function firstUrl(text: string): string | null {
  const match = text.match(URL_RE);
  return match?.[0] || null;
}

export function buildSharePayload(input: {
  text?: string | null;
  webUrl?: string | null;
  files?: { fileName?: string | null; path?: string | null; mimeType?: string | null }[];
  source: IncomingShare['source'];
}): IncomingShare {
  const files = input.files || [];
  const image = files.find((file) => (file.mimeType || '').startsWith('image/')) || files[0];
  const text = (input.text || '').trim();
  const url = (input.webUrl || firstUrl(text) || '').trim() || null;
  const imageName = image?.fileName || (image ? 'shared image' : null);
  const contentParts = [
    text,
    url && !text.includes(url) ? url : '',
    imageName
      ? `Shared image: ${imageName}. CLNCH stored the share metadata and did not invent text from the image.`
      : '',
  ].filter(Boolean);
  const content = contentParts.join('\n\n') || (imageName ? `Shared image: ${imageName}` : '');
  return {
    content,
    source: input.source,
    sourceUrl: url,
    capturedAt: new Date().toISOString(),
    imageName,
    looksLikeOpportunity: Boolean(url) || OPPORTUNITY_RE.test(content),
  };
}
