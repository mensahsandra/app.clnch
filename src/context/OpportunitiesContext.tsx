import { createContext, useContext, useState, useCallback, useEffect, useRef, type ReactNode } from 'react';
import { supabase } from '../services/supabase';
import { useAuth } from './AuthContext';
import type { Opportunity } from '../types';
import { extractSourceDomain, sanitizeSafeHttpUrl } from '../../shared/opportunityMemory';

interface OpportunitiesContextValue {
  opportunities: Opportunity[];
  loading: boolean;
  error: string | null;
  addOpportunity: (opp: Opportunity) => void;
  updateOpportunity: (id: string, patch: Partial<Opportunity>) => void;
  deleteOpportunity: (id: string) => void;
  refresh: () => Promise<void>;
}

const OpportunitiesContext = createContext<OpportunitiesContextValue | null>(null);

function daysUntil(deadline?: string): number {
  if (!deadline) return 30;
  const parsed = Date.parse(deadline);
  if (Number.isNaN(parsed)) return 30;
  return Math.max(0, Math.ceil((parsed - Date.now()) / 86400000));
}

function urgencyFromDays(days: number): 'High' | 'Medium' | 'Low' {
  if (days <= 7) return 'High';
  if (days <= 21) return 'Medium';
  return 'Low';
}

function mapRowToOpportunity(row: Record<string, unknown>): Opportunity {
  const deadline = row.deadline as string | undefined;
  const days = daysUntil(deadline);
  const link = row.link as string | undefined;
  const rawImageUrl = row.image_url as string | undefined;
  const safeImageUrl = sanitizeSafeHttpUrl(rawImageUrl) || undefined;
  return {
    id: row.id as string,
    title: (row.title as string) || (row.organization as string) || 'Untitled Opportunity',
    org: row.organization as string,
    category: row.category as Opportunity['category'],
    status: row.status as Opportunity['status'],
    urgency: urgencyFromDays(days),
    daysLeft: days,
    deadline: deadline || undefined,
    deadlineText: (row.deadline_text as string | undefined) || undefined,
    link,
    sourceDomain: (row.source_domain as string | undefined) || extractSourceDomain(link) || undefined,
    sourceTitle: (row.source_title as string | undefined) || undefined,
    sourceContent: (row.source_content as string | undefined) || undefined,
    sourceUrlNormalized: (row.source_url_normalized as string | undefined) || undefined,
    imageUrl: safeImageUrl,
    imageOrigin: (row.image_origin as Opportunity['imageOrigin']) || undefined,
    imageStoragePath: (row.image_storage_path as string | undefined) || undefined,
    imageCapturedAt: (row.image_captured_at as string | undefined) || undefined,
    fundingType: (row.funding_type as string | undefined) || undefined,
    eligibility: (row.eligibility as string | undefined) || undefined,
    requirements: row.requirements as string[] | undefined,
    location: row.location as string | undefined,
    contact: undefined,
    description: row.description as string | undefined,
    award_value: row.award_value as string | undefined,
    eligibility_regions: row.eligibility_regions as string[] | undefined,
    application_url: row.application_url as string | undefined,
    verificationStatus: (row.verification_status as Opportunity['verificationStatus']) || 'source_captured',
    memoryState: (row.memory_state as Opportunity['memoryState']) || undefined,
    evidenceRefs: Array.isArray(row.evidence_refs) ? (row.evidence_refs as Opportunity['evidenceRefs']) : undefined,
    originalCaptureNote: (row.original_capture_note as string | undefined) || undefined,
    userNotes: (row.user_notes as string | undefined) || undefined,
    userCorrections: Array.isArray(row.user_corrections)
      ? (row.user_corrections as Opportunity['userCorrections'])
      : undefined,
    captureChannel: (row.capture_channel as Opportunity['captureChannel']) || 'web',
    capturedAt: (row.captured_at as string | undefined) || (row.created_at as string | undefined) || undefined,
    lastInvestigatedAt: (row.last_investigated_at as string | undefined) || undefined,
    monitorStatus: (row.monitor_status as Opportunity['monitorStatus']) || undefined,
    monitorGoal: (row.monitor_goal as string | undefined) || undefined,
    monitorId: (row.monitor_id as string | undefined) || undefined,
    lastCheckedAt: (row.last_checked_at as string | undefined) || undefined,
    changeSummary: (row.change_summary as string | undefined) || undefined,
    archived: row.status === 'archived',
    createdAt: (row.created_at as string | undefined) || undefined,
  };
}

export function OpportunitiesProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const [opportunities, setOpportunities] = useState<Opportunity[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const loadedForUserRef = useRef<string | null>(null);

  const fetchOpportunities = useCallback(async (forceSpinner = false) => {
    if (!userId) {
      loadedForUserRef.current = null;
      setLoading(false);
      return;
    }

    const isInitialForUser = loadedForUserRef.current !== userId;
    if (isInitialForUser || forceSpinner) {
      setLoading(true);
    }
    setError(null);

    try {
      const { data, error: fetchError } = await supabase
        .from('opportunities')
        .select('*')
        .order('created_at', { ascending: false });

      if (fetchError) throw fetchError;

      const mapped = (data || []).map(mapRowToOpportunity);
      setOpportunities(mapped);
      loadedForUserRef.current = userId;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load opportunities';
      setError(message);
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    fetchOpportunities(false);
  }, [fetchOpportunities]);

  const addOpportunity = useCallback((opp: Opportunity) => {
    setOpportunities((prev) => [opp, ...prev]);
  }, []);

  const updateOpportunity = useCallback((id: string, patch: Partial<Opportunity>) => {
    setOpportunities((prev) => prev.map((o) => (o.id === id ? { ...o, ...patch } : o)));
  }, []);

  const deleteOpportunity = useCallback((id: string) => {
    setOpportunities((prev) => prev.filter((o) => o.id !== id));
  }, []);

  const refresh = useCallback(async () => {
    await fetchOpportunities();
  }, [fetchOpportunities]);

  return (
    <OpportunitiesContext.Provider value={{ opportunities, loading, error, addOpportunity, updateOpportunity, deleteOpportunity, refresh }}>
      {children}
    </OpportunitiesContext.Provider>
  );
}

export function useOpportunities() {
  const ctx = useContext(OpportunitiesContext);
  if (!ctx) throw new Error('useOpportunities must be used within OpportunitiesProvider');
  return ctx;
}
