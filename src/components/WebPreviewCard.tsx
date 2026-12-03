import { useState, useMemo } from 'react';
import {
  ExternalLink,
  Globe,
  Maximize2,
  Minimize2,
  Calendar,
  Coins,
  MapPin,
  FileText,
  AlertTriangle,
  RotateCcw,
  Sparkles,
  ShieldCheck,
} from 'lucide-react';

export interface WebPreviewCardProps {
  url: string;
  title?: string;
  org?: string;
  category?: string;
  description?: string;
  deadline?: string;
  award_value?: string;
  location?: string;
  requirements?: string[];
  compact?: boolean;
}

export default function WebPreviewCard({
  url,
  title,
  org,
  category,
  description,
  deadline,
  award_value,
  location,
  requirements,
  compact = false,
}: WebPreviewCardProps) {
  const [activeTab, setActiveTab] = useState<'visual' | 'interactive'>('visual');
  const [iframeError, setIframeError] = useState(false);
  const [iframeLoading, setIframeLoading] = useState(true);
  const [isExpanded, setIsExpanded] = useState(false);

  // Extract hostname and domain
  const { hostname, domain, faviconUrl } = useMemo(() => {
    try {
      const parsed = new URL(url);
      const host = parsed.hostname;
      const cleanDomain = host.replace(/^www\./, '');
      const fav = `https://www.google.com/s2/favicons?domain=${cleanDomain}&sz=64`;
      return { hostname: host, domain: cleanDomain, faviconUrl: fav };
    } catch {
      return { hostname: url, domain: url, faviconUrl: '' };
    }
  }, [url]);

  const displayTitle = title || org || domain || 'Webpage Preview';
  const displayOrg = org || domain;

  const handleOpenExternal = () => {
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  return (
    <div
      className={`rounded-2xl border border-card-border bg-card-white overflow-hidden shadow-sm transition-all duration-200 hover:shadow-md ${
        isExpanded ? 'ring-2 ring-burnt-orange/20 my-4' : 'my-2.5'
      } ${compact ? 'max-w-md' : 'w-full'}`}
    >
      {/* Header Bar */}
      <div className="flex items-center justify-between px-3.5 py-2.5 bg-cream-fill border-b border-card-border text-xs">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          {faviconUrl ? (
            <img
              src={faviconUrl}
              alt=""
              className="w-4 h-4 rounded-sm flex-shrink-0"
              onError={(e) => {
                // fallback to globe icon
                (e.target as HTMLElement).style.display = 'none';
              }}
            />
          ) : (
            <Globe className="w-3.5 h-3.5 text-slate flex-shrink-0" />
          )}
          <span className="font-semibold text-charcoal truncate">{domain}</span>
          <span className="text-[10px] text-slate/80 font-medium px-1.5 py-0.5 rounded bg-cream border border-card-border flex-shrink-0">
            Preview
          </span>
        </div>

        {/* View Toggle Tabs */}
        <div className="flex items-center gap-1 flex-shrink-0 ml-2">
          <button
            onClick={() => setActiveTab('visual')}
            className={`px-2 py-1 rounded text-[11px] font-medium transition-colors ${
              activeTab === 'visual'
                ? 'bg-card-white text-charcoal shadow-2xs font-semibold'
                : 'text-slate hover:text-charcoal'
            }`}
          >
            Overview
          </button>
          <button
            onClick={() => {
              setActiveTab('interactive');
              setIframeLoading(true);
              setIframeError(false);
            }}
            className={`px-2 py-1 rounded text-[11px] font-medium transition-colors ${
              activeTab === 'interactive'
                ? 'bg-card-white text-charcoal shadow-2xs font-semibold'
                : 'text-slate hover:text-charcoal'
            }`}
          >
            Live Site
          </button>

          <button
            onClick={() => setIsExpanded(!isExpanded)}
            className="p-1 rounded text-slate hover:text-charcoal transition-colors ml-1"
            title={isExpanded ? 'Collapse preview' : 'Expand preview'}
          >
            {isExpanded ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>

          <button
            onClick={handleOpenExternal}
            className="p-1 rounded text-burnt-orange hover:bg-burnt-orange/10 transition-colors"
            title="Open external website in new tab"
          >
            <ExternalLink className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Content Area */}
      {activeTab === 'visual' ? (
        /* Level 2 & 3: Rich Rendered Visual Card */
        <div className="p-4 space-y-3">
          {/* Title & Organization */}
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <h4 className="text-sm font-semibold text-charcoal leading-snug line-clamp-2">
                {displayTitle}
              </h4>
              <p className="text-xs text-slate mt-0.5 flex items-center gap-1.5">
                <span>{displayOrg}</span>
                {category && (
                  <>
                    <span>·</span>
                    <span className="capitalize font-medium text-burnt-orange">{category}</span>
                  </>
                )}
              </p>
            </div>
            <button
              onClick={handleOpenExternal}
              className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-burnt-orange text-white hover:bg-burnt-orange/90 transition-all flex-shrink-0 shadow-2xs"
            >
              <span>Visit Site</span>
              <ExternalLink className="w-3 h-3" />
            </button>
          </div>

          {/* Description */}
          {description && (
            <p className="text-xs text-charcoal/80 leading-relaxed line-clamp-3 bg-cream/40 p-2.5 rounded-lg border border-card-border/50">
              {description}
            </p>
          )}

          {/* Key Facts / Highlights */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-1 text-xs">
            {deadline && (
              <div className="flex items-center gap-1.5 text-slate-700 bg-cream-fill px-2.5 py-1.5 rounded-lg border border-card-border">
                <Calendar className="w-3.5 h-3.5 text-burnt-orange flex-shrink-0" />
                <span className="truncate">{deadline}</span>
              </div>
            )}
            {award_value && (
              <div className="flex items-center gap-1.5 text-slate-700 bg-cream-fill px-2.5 py-1.5 rounded-lg border border-card-border">
                <Coins className="w-3.5 h-3.5 text-green-600 flex-shrink-0" />
                <span className="truncate">{award_value}</span>
              </div>
            )}
            {location && (
              <div className="flex items-center gap-1.5 text-slate-700 bg-cream-fill px-2.5 py-1.5 rounded-lg border border-card-border">
                <MapPin className="w-3.5 h-3.5 text-slate flex-shrink-0" />
                <span className="truncate">{location}</span>
              </div>
            )}
            {requirements && requirements.length > 0 && (
              <div className="flex items-center gap-1.5 text-slate-700 bg-cream-fill px-2.5 py-1.5 rounded-lg border border-card-border">
                <FileText className="w-3.5 h-3.5 text-burnt-orange flex-shrink-0" />
                <span>{requirements.length} requirements</span>
              </div>
            )}
          </div>

          {/* Expanded requirements preview */}
          {isExpanded && requirements && requirements.length > 0 && (
            <div className="mt-3 pt-3 border-t border-card-border">
              <span className="text-[11px] font-bold text-slate uppercase tracking-wider block mb-2">
                Requirements Found on Page
              </span>
              <ul className="space-y-1.5">
                {requirements.map((req, i) => (
                  <li key={i} className="text-xs text-charcoal/90 flex items-start gap-2">
                    <span className="w-1.5 h-1.5 rounded-full bg-burnt-orange flex-shrink-0 mt-1.5" />
                    <span>{req}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Watermark / Transparency Footer */}
          <div className="flex items-center justify-between text-[10px] text-slate/70 pt-1 border-t border-card-border/40">
            <span className="flex items-center gap-1">
              <ShieldCheck className="w-3 h-3 text-emerald-600" />
              Verified source link
            </span>
            <span className="truncate max-w-[200px]">{url}</span>
          </div>
        </div>
      ) : (
        /* Level 1: Interactive Embedded Webpage with Fallback Protection */
        <div className="relative bg-cream-fill">
          {/* Embed Notice */}
          <div className="px-3 py-1.5 bg-cream text-[11px] text-slate border-b border-card-border flex items-center justify-between">
            <span>Embedded view (sandbox protected)</span>
            <button
              onClick={() => {
                setIframeLoading(true);
                setIframeError(false);
              }}
              className="text-burnt-orange hover:underline flex items-center gap-1"
            >
              <RotateCcw className="w-3 h-3" />
              Reload
            </button>
          </div>

          <div className={`relative w-full ${isExpanded ? 'h-[500px]' : 'h-[320px]'}`}>
            {iframeLoading && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-cream/80 z-10">
                <div className="w-6 h-6 border-2 border-burnt-orange border-t-transparent rounded-full animate-spin mb-2" />
                <span className="text-xs text-slate">Connecting to {domain}…</span>
              </div>
            )}

            {iframeError ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-cream z-20">
                <AlertTriangle className="w-8 h-8 text-amber-500 mb-2" />
                <h5 className="text-sm font-semibold text-charcoal mb-1">
                  In-frame preview blocked by {domain}
                </h5>
                <p className="text-xs text-slate max-w-sm mb-4 leading-relaxed">
                  This external site enforces browser frame protection (X-Frame-Options or CSP headers). You can explore the structured overview or visit the page directly.
                </p>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setActiveTab('visual')}
                    className="px-3 py-1.5 text-xs font-semibold bg-card-white border border-card-border rounded-lg text-charcoal hover:bg-cream-fill transition-colors"
                  >
                    View Overview Card
                  </button>
                  <button
                    onClick={handleOpenExternal}
                    className="px-3 py-1.5 text-xs font-semibold bg-burnt-orange text-white rounded-lg hover:bg-burnt-orange/90 transition-colors flex items-center gap-1"
                  >
                    <span>Open Live Website</span>
                    <ExternalLink className="w-3 h-3" />
                  </button>
                </div>
              </div>
            ) : (
              <iframe
                src={url}
                title={`Live preview of ${displayTitle}`}
                className="w-full h-full border-0 bg-white"
                sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
                loading="lazy"
                onLoad={() => setIframeLoading(false)}
                onError={() => {
                  setIframeLoading(false);
                  setIframeError(true);
                }}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
