import { useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  MoreHorizontal,
  ExternalLink,
  ArrowUpRight,
  Archive,
  Globe,
  FileText,
  GraduationCap,
  GitBranch,
  Link2,
  MessageSquare,
  Image as ImageIcon,
} from 'lucide-react';
import type { CaptureMediaType } from '../services/captureService';
import type { TrailNodeColor } from './WindingCaptureTrail';

export interface TimelineCaptureItem {
  id: string;
  captureType: CaptureMediaType;
  title: string;
  description?: string;
  reason?: string;
  sourceLabel: string;
  sourceUrl?: string;
  domain?: string;
  thumbnailUrl?: string;
  fileName?: string;
  fileType?: string;
  fileSize?: string;
  threadLabel?: string;
  threadKind?: 'category' | 'thread' | 'unlinked';
  providerLabel?: string;
  timestampMs: number;
  timeLabel: string;
  to: string;
  nodeColor: TrailNodeColor;
  sourceEntity: 'opportunity' | 'session' | 'import';
  rawEntityId: string;
}

interface CaptureTimelineCardProps {
  key?: string | number;
  item: TimelineCaptureItem;
  isBookmarked: boolean;
  onOpen: (item: TimelineCaptureItem) => void;
  onToggleBookmark: (id: string) => void;
  onArchive: (item: TimelineCaptureItem) => void;
}

const TYPE_DISPLAY_LABEL: Record<CaptureMediaType, string> = {
  link: 'Link',
  screenshot: 'Screenshot',
  document: 'Document',
  note: 'Note',
  conversation: 'Conversation',
};

function CaptureVisualPreview({ item }: { item: TimelineCaptureItem }) {
  const [imgFailed, setImgFailed] = useState(false);
  const [faviconFailed, setFaviconFailed] = useState(false);

  if (item.captureType === 'screenshot') {
    if (item.thumbnailUrl && !imgFailed) {
      return (
        <div className="w-full sm:w-[156px] h-[96px] sm:h-[84px] rounded-xl overflow-hidden border border-[#E5DCCD] bg-[#F4EEE4] flex-shrink-0">
          <img
            src={item.thumbnailUrl}
            alt={item.title}
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover"
          />
        </div>
      );
    }
    return (
      <div className="w-full sm:w-[156px] h-[84px] rounded-xl border border-[#E5DCCD] bg-[#F5EFE6] flex flex-col items-center justify-center gap-1 text-[#7D6660] flex-shrink-0 px-3">
        <ImageIcon className="w-5 h-5 text-[#215B52]" strokeWidth={1.6} />
        <span className="text-[11px] font-medium truncate max-w-full">
          {item.sourceLabel || 'Screenshot'}
        </span>
      </div>
    );
  }

  if (item.captureType === 'document') {
    const badgeText = (
      item.fileType ||
      item.fileName?.split('.').pop() ||
      'DOC'
    )
      .toUpperCase()
      .slice(0, 5);
    const isPdf = badgeText === 'PDF';
    return (
      <div className="relative w-full sm:w-[156px] h-[84px] rounded-xl border border-[#E2D9CB] bg-[#FCFBF8] p-2.5 flex flex-col justify-between overflow-hidden flex-shrink-0 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.6)]">
        <div className="pr-2 space-y-1">
          <p className="text-[11px] font-semibold text-[#2E1412] leading-tight line-clamp-2">
            {item.fileName || item.title}
          </p>
          <div className="space-y-1 pt-0.5">
            <div className="h-1 w-4/5 rounded-full bg-[#E8E1D5]" />
            <div className="h-1 w-3/5 rounded-full bg-[#EFE9DF]" />
          </div>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1 text-[10px] text-[#7D6660] truncate">
            <FileText className="w-3 h-3 flex-shrink-0" />
            {item.fileSize || 'Document'}
          </span>
          <span
            className={`px-1.5 py-0.5 rounded text-[10px] font-bold tracking-wide text-white flex-shrink-0 ${
              isPdf ? 'bg-[#C41E1A]' : 'bg-[#3F5C30]'
            }`}
          >
            {badgeText}
          </span>
        </div>
      </div>
    );
  }

  if (item.captureType === 'note') {
    const noteBody = item.reason || item.description || '';
    const noteLines = noteBody
      .split(/\n+/)
      .map((l) => l.trim())
      .filter(Boolean)
      .slice(0, 3);

    return (
      <div
        className="w-full sm:w-[156px] h-[84px] rounded-xl border border-[#E8CF6D] p-2.5 flex flex-col justify-between overflow-hidden flex-shrink-0"
        style={{
          background: 'linear-gradient(145deg, #FDF2BA 0%, #F9E697 100%)',
        }}
      >
        <p className="font-editorial italic font-semibold text-[11.5px] leading-tight text-[#3E2B14] truncate">
          {item.title}
        </p>
        {noteLines.length > 0 ? (
          <ul className="space-y-0.5 mt-1">
            {noteLines.map((line, i) => (
              <li
                key={i}
                className="text-[10px] leading-tight text-[#5F4720] truncate flex items-center gap-1"
              >
                <span className="w-1 h-1 rounded-full bg-[#D9821E] flex-shrink-0" />
                <span className="truncate">{line}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[10px] text-[#6E5327] line-clamp-2">Saved note</p>
        )}
      </div>
    );
  }

  if (item.captureType === 'conversation') {
    return (
      <div className="w-full sm:w-[156px] h-[84px] rounded-xl border border-[#DCE5EA] bg-[#F3F7F9] p-2.5 flex flex-col justify-between overflow-hidden flex-shrink-0">
        <div className="flex items-center gap-1.5 text-[10px] font-semibold text-[#23526B]">
          <MessageSquare className="w-3 h-3 flex-shrink-0" />
          <span className="truncate">{item.providerLabel || item.sourceLabel}</span>
        </div>
        <div className="rounded-lg bg-white/90 border border-[#DFEAEE] px-2 py-1.5">
          <p className="text-[10.5px] text-[#354B56] leading-snug line-clamp-2">
            {item.description || item.title}
          </p>
        </div>
      </div>
    );
  }

  // Link preview card (real favicon + domain + title/thumbnail)
  const faviconUrl =
    item.domain && !faviconFailed
      ? `https://www.google.com/s2/favicons?domain=${encodeURIComponent(item.domain)}&sz=32`
      : undefined;

  if (item.thumbnailUrl && !imgFailed) {
    return (
      <div className="relative w-full sm:w-[156px] h-[84px] rounded-xl overflow-hidden border border-[#E4DBCC] bg-[#F5F1EA] flex-shrink-0">
        <img
          src={item.thumbnailUrl}
          alt={item.title}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="w-full h-full object-cover"
        />
        {item.domain && (
          <span className="absolute left-1.5 bottom-1.5 px-1.5 py-0.5 rounded bg-white/92 text-[9.5px] font-medium text-[#2E1412] max-w-[130px] truncate shadow-2xs">
            {item.domain}
          </span>
        )}
      </div>
    );
  }

  return (
    <div
      className="w-full sm:w-[156px] h-[84px] rounded-xl border border-[#DFD8CA] p-2.5 flex flex-col justify-between overflow-hidden flex-shrink-0"
      style={{
        background:
          'linear-gradient(135deg, #F6FAFE 0%, #EEF4F8 58%, #F8F1E3 100%)',
      }}
    >
      <div className="flex items-center gap-1.5 min-w-0">
        {faviconUrl ? (
          <img
            src={faviconUrl}
            alt=""
            onError={() => setFaviconFailed(true)}
            className="w-3.5 h-3.5 rounded-xs flex-shrink-0"
          />
        ) : (
          <Globe className="w-3.5 h-3.5 text-[#2E5B88] flex-shrink-0" />
        )}
        <span className="text-[10px] font-medium text-[#4A6074] truncate">
          {item.domain || item.sourceLabel}
        </span>
      </div>
      <div>
        <p className="text-[11.5px] font-bold text-[#1D3248] leading-snug line-clamp-2">
          {item.title}
        </p>
      </div>
    </div>
  );
}

export default function CaptureTimelineCard({
  item,
  isBookmarked,
  onOpen,
  onToggleBookmark,
  onArchive,
}: CaptureTimelineCardProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const desktopMenuRef = useRef<HTMLDivElement>(null);
  const mobileMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      const inDesktop = desktopMenuRef.current?.contains(target);
      const inMobile = mobileMenuRef.current?.contains(target);
      if (!inDesktop && !inMobile) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [menuOpen]);

  const subtitleText = item.reason || item.description;

  const badgeStyle =
    item.threadKind === 'thread'
      ? 'bg-[#E2EFFC] text-[#1E56A0]'
      : item.threadKind === 'category'
        ? 'bg-[#E7F2D7] text-[#355A22]'
        : 'bg-[#F2EDE4] text-[#5B4944]';

  const BadgeIcon =
    item.threadKind === 'thread'
      ? GitBranch
      : item.threadKind === 'category'
        ? GraduationCap
        : Link2;

  const badgeLabel = item.threadLabel || 'Not linked yet';

  const renderActions = (mobile = false) => (
    <div
      className={`flex items-center gap-0.5 flex-shrink-0 ${
        mobile ? 'sm:hidden' : 'hidden sm:flex'
      }`}
      onClick={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        onClick={() => onToggleBookmark(item.id)}
        aria-label={isBookmarked ? 'Remove bookmark' : 'Bookmark capture'}
        title={isBookmarked ? 'Remove bookmark' : 'Bookmark capture'}
        className="w-8 h-8 rounded-lg flex items-center justify-center text-[#5C4641] hover:bg-[#F4EDE2] transition-colors cursor-pointer"
      >
        <Bookmark
          className={`w-4 h-4 transition-colors ${
            isBookmarked ? 'fill-[#EB6E2D] text-[#EB6E2D]' : 'text-[#5C4641]'
          }`}
          strokeWidth={1.75}
        />
      </button>

      <div ref={mobile ? mobileMenuRef : desktopMenuRef} className="relative">
        <button
          type="button"
          onClick={() => setMenuOpen((prev) => !prev)}
          aria-label="More capture actions"
          aria-expanded={menuOpen}
          className="w-8 h-8 rounded-lg flex items-center justify-center text-[#5C4641] hover:bg-[#F4EDE2] transition-colors cursor-pointer"
        >
          <MoreHorizontal className="w-4 h-4" strokeWidth={1.8} />
        </button>

        {menuOpen && (
          <div
            role="menu"
            className="absolute right-0 top-full mt-1 w-48 rounded-xl bg-[#FFFCF7] border border-[#E6DDD0] shadow-lg py-1.5 z-40 animate-fade-in"
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                onOpen(item);
              }}
              className="w-full px-3 py-2 text-left text-xs font-medium text-[#2E1412] hover:bg-[#F5EFE4] flex items-center gap-2 cursor-pointer"
            >
              <ArrowUpRight className="w-3.5 h-3.5 text-[#D25F21]" />
              <span>Open in workspace</span>
            </button>

            {item.sourceUrl && (
              <a
                href={item.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                role="menuitem"
                onClick={() => setMenuOpen(false)}
                className="w-full px-3 py-2 text-left text-xs font-medium text-[#2E1412] hover:bg-[#F5EFE4] flex items-center gap-2"
              >
                <ExternalLink className="w-3.5 h-3.5 text-[#5C4641]" />
                <span>Open original link</span>
              </a>
            )}

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                onToggleBookmark(item.id);
              }}
              className="w-full px-3 py-2 text-left text-xs font-medium text-[#2E1412] hover:bg-[#F5EFE4] flex items-center gap-2 cursor-pointer"
            >
              <Bookmark className="w-3.5 h-3.5 text-[#5C4641]" />
              <span>{isBookmarked ? 'Remove bookmark' : 'Bookmark capture'}</span>
            </button>

            <div className="my-1 border-t border-[#EFE7DA]" />

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                onArchive(item);
              }}
              className="w-full px-3 py-2 text-left text-xs font-medium text-[#9A3224] hover:bg-[#FCEEEA] flex items-center gap-2 cursor-pointer"
            >
              <Archive className="w-3.5 h-3.5" />
              <span>Archive capture</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <article
      data-trail-node
      onClick={() => onOpen(item)}
      className="group rounded-[18px] bg-[#FFFCF7] border border-[#EAE1D3] shadow-[0_2px_10px_rgba(46,20,18,0.04)] hover:shadow-[0_6px_18px_rgba(46,20,18,0.075)] hover:border-[#DFC8B0] transition-all px-4 sm:px-5 py-3.5 cursor-pointer"
    >
      <div className="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-5 min-w-0">
        {/* Mobile compact metadata & actions bar */}
        <div className="flex sm:hidden items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs">
            <span className="font-semibold text-[#2E1412] tabular-nums">
              {item.timeLabel}
            </span>
            <span className="text-[#B8AAA3]" aria-hidden="true">
              ·
            </span>
            <span className="text-[#7D6660] font-medium">
              {TYPE_DISPLAY_LABEL[item.captureType]}
            </span>
          </div>
          {renderActions(true)}
        </div>

        {/* Desktop Time & Type Column */}
        <div className="hidden sm:flex flex-col w-[72px] flex-shrink-0">
          <span className="text-[13.5px] font-semibold text-[#2E1412] tabular-nums leading-snug">
            {item.timeLabel}
          </span>
          <span className="text-[12px] text-[#7D6660] mt-0.5">
            {TYPE_DISPLAY_LABEL[item.captureType]}
          </span>
        </div>

        {/* Visual Content Preview */}
        <CaptureVisualPreview item={item} />

        {/* Capture Details Column */}
        <div className="flex-1 min-w-0">
          <h3 className="text-[15.5px] font-bold text-[#2E1412] leading-snug truncate group-hover:text-[#B84A14] transition-colors">
            {item.title}
          </h3>
          {subtitleText && (
            <p className="text-[13px] text-[#6B5650] line-clamp-2 leading-relaxed mt-0.5">
              {subtitleText}
            </p>
          )}

          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11.5px] font-medium ${badgeStyle}`}
            >
              <BadgeIcon className="w-3.5 h-3.5 flex-shrink-0" strokeWidth={1.75} />
              <span className="truncate max-w-[200px]">{badgeLabel}</span>
            </span>
          </div>
        </div>

        {/* Desktop Actions Column */}
        {renderActions(false)}
      </div>
    </article>
  );
}
