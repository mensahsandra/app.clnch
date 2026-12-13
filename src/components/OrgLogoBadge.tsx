import { useState, useEffect } from 'react';
import { Briefcase, GraduationCap } from 'lucide-react';

interface OrgLogoBadgeProps {
  name?: string;
  domain?: string;
  kind: 'experience' | 'education';
  sizeClass?: string;
  iconClass?: string;
}

interface CachedLogoEntry {
  logoUrl: string | null;
}

const clientLogoCache = new Map<string, CachedLogoEntry>();
const pendingRequests = new Map<string, Promise<CachedLogoEntry>>();

async function resolveOrgLogo(name: string, domain?: string): Promise<CachedLogoEntry> {
  const key = `${(domain || '').toLowerCase()}::${name.trim().toLowerCase()}`;
  const cached = clientLogoCache.get(key);
  if (cached) return cached;

  const inflight = pendingRequests.get(key);
  if (inflight) return inflight;

  const promise = (async () => {
    try {
      const params = new URLSearchParams();
      if (name.trim()) params.set('name', name.trim());
      if (domain?.trim()) params.set('domain', domain.trim());
      const res = await fetch(`/api/org-logo?${params.toString()}`);
      if (!res.ok) {
        const miss = { logoUrl: null };
        clientLogoCache.set(key, miss);
        return miss;
      }
      const data = (await res.json()) as { logoUrl?: string | null };
      const entry = { logoUrl: data.logoUrl || null };
      clientLogoCache.set(key, entry);
      return entry;
    } catch {
      const miss = { logoUrl: null };
      clientLogoCache.set(key, miss);
      return miss;
    } finally {
      pendingRequests.delete(key);
    }
  })();

  pendingRequests.set(key, promise);
  return promise;
}

export default function OrgLogoBadge({
  name = '',
  domain,
  kind,
  sizeClass = 'w-10 h-10 rounded-xl',
  iconClass = 'w-4 h-4',
}: OrgLogoBadgeProps) {
  const trimmedName = name.trim();
  const cacheKey = `${(domain || '').toLowerCase()}::${trimmedName.toLowerCase()}`;
  const [logoUrl, setLogoUrl] = useState<string | null>(() => {
    return clientLogoCache.get(cacheKey)?.logoUrl ?? null;
  });
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
    if (!trimmedName && !domain) {
      setLogoUrl(null);
      return;
    }

    const cached = clientLogoCache.get(cacheKey);
    if (cached) {
      setLogoUrl(cached.logoUrl);
      return;
    }

    let active = true;
    void resolveOrgLogo(trimmedName, domain).then((entry) => {
      if (active) {
        setLogoUrl(entry.logoUrl);
      }
    });

    return () => {
      active = false;
    };
  }, [trimmedName, domain, cacheKey]);

  const FallbackIcon = kind === 'education' ? GraduationCap : Briefcase;

  if (logoUrl && !imgFailed) {
    return (
      <div
        className={`${sizeClass} bg-white border border-[#e7e4dc] flex items-center justify-center shrink-0 overflow-hidden p-1.5 shadow-2xs`}
      >
        <img
          src={logoUrl}
          alt={trimmedName || (kind === 'education' ? 'Institution logo' : 'Company logo')}
          referrerPolicy="no-referrer"
          className="w-full h-full object-contain rounded-md"
          onLoad={(e) => {
            if (e.currentTarget.naturalWidth <= 16) {
              setImgFailed(true);
            }
          }}
          onError={() => setImgFailed(true)}
        />
      </div>
    );
  }

  return (
    <div
      className={`${sizeClass} bg-[#edf1ef] text-[#082820] flex items-center justify-center shrink-0`}
    >
      <FallbackIcon className={iconClass} />
    </div>
  );
}
