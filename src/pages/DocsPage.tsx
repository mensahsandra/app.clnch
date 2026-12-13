import { useEffect } from 'react';
import { ExternalLink, BookOpen } from 'lucide-react';

const DOCS_URL = 'https://docs.clnch.tech/';

export default function DocsPage() {
  useEffect(() => {
    window.location.replace(DOCS_URL);
  }, []);

  return (
    <div className="min-h-full bg-cream flex items-center justify-center p-6">
      <div className="max-w-md w-full bg-card-white border border-card-border rounded-2xl p-6 text-center space-y-4 shadow-xs">
        <div className="w-11 h-11 rounded-xl bg-cream-fill text-burnt-orange flex items-center justify-center mx-auto">
          <BookOpen className="w-5 h-5" />
        </div>
        <div className="space-y-1.5">
          <h1 className="text-base font-bold text-charcoal">CLNCH Help &amp; Docs</h1>
          <p className="text-xs text-slate leading-relaxed">
            Redirecting you to our documentation and announcements portal at docs.clnch.tech.
          </p>
        </div>
        <a
          href={DOCS_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-burnt-orange text-white text-xs font-semibold hover:opacity-90 transition-opacity"
        >
          <span>Open docs.clnch.tech</span>
          <ExternalLink className="w-3.5 h-3.5" />
        </a>
      </div>
    </div>
  );
}
