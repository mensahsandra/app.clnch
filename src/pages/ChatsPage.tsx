import { useState, useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { supabase } from '../services/supabase';
import { type ApplicationSession } from '../types';
import UnifiedChatWorkspace from '../components/UnifiedChatWorkspace';

export default function ChatsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const activeSessionIdFromUrl = searchParams.get('id');
  const isNewFromUrl = searchParams.get('new') === '1';

  const initialUrlIdRef = useRef(activeSessionIdFromUrl);
  const initialIsNewRef = useRef(isNewFromUrl);

  const [sessions, setSessions] = useState<ApplicationSession[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(
    isNewFromUrl ? null : activeSessionIdFromUrl || null
  );
  const [isCreatingNew, setIsCreatingNew] = useState<boolean>(isNewFromUrl);
  const [geminiConfigured, setGeminiConfigured] = useState(false);
  const draftMapRef = useRef<Record<string, string>>({});

  useEffect(() => {
    fetch('/api/health')
      .then((res) => res.json())
      .then((data) => {
        setGeminiConfigured(Boolean(data.geminiConfigured));
      })
      .catch(() => {
        setGeminiConfigured(false);
      });
  }, []);

  useEffect(() => {
    let active = true;

    async function loadSessions() {
      try {
        const { data, error } = await supabase
          .from('application_sessions')
          .select('*')
          .order('last_active_at', { ascending: false })
          .limit(80);

        if (error) throw new Error(error.message);
        if (!active) return;

        const list = (data ?? []) as ApplicationSession[];
        setSessions(list);

        const urlNew = initialIsNewRef.current;
        const urlId = initialUrlIdRef.current;

        if (urlNew) {
          setIsCreatingNew(true);
          setSelectedSessionId(null);
        } else if (urlId && list.some((s) => s.id === urlId)) {
          setSelectedSessionId(urlId);
          setIsCreatingNew(false);
        } else {
          const firstActive = list.find((s) => s.status !== 'archived') || list[0];
          if (firstActive) {
            setSelectedSessionId(firstActive.id);
            setIsCreatingNew(false);
            setSearchParams({ id: firstActive.id }, { replace: true });
          } else {
            setSelectedSessionId(null);
            setIsCreatingNew(true);
            setSearchParams({ new: '1' }, { replace: true });
          }
        }
      } catch (err) {
        console.warn('[CLNCH Chats] Failed to load sessions:', err);
        if (active && !initialUrlIdRef.current) {
          setIsCreatingNew(true);
          setSearchParams({ new: '1' }, { replace: true });
        }
      }
    }

    loadSessions();
    return () => {
      active = false;
    };
  }, [setSearchParams]);

  // Sync external URL navigation (e.g., selecting a chat from NavSidebar Recents menu)
  useEffect(() => {
    if (isNewFromUrl) {
      setIsCreatingNew(true);
      setSelectedSessionId(null);
      return;
    }
    if (activeSessionIdFromUrl) {
      setIsCreatingNew(false);
      setSelectedSessionId(activeSessionIdFromUrl);
    }
  }, [activeSessionIdFromUrl, isNewFromUrl]);

  return (
    <UnifiedChatWorkspace
      sessionId={isCreatingNew ? null : selectedSessionId}
      mode="split"
      initialSession={sessions.find((s) => s.id === selectedSessionId) || null}
      sessions={sessions}
      isNewChat={isCreatingNew}
      geminiConfigured={geminiConfigured}
      onNewChat={() => {
        setIsCreatingNew(true);
        setSelectedSessionId(null);
        setSearchParams({ new: '1' }, { replace: true });
      }}
      onSelectSession={(sid) => {
        setIsCreatingNew(false);
        setSelectedSessionId(sid);
        setSearchParams({ id: sid }, { replace: true });
      }}
      onSessionUpdated={(sid, patch) => {
        setSessions((prev) => prev.map((s) => (s.id === sid ? { ...s, ...patch } : s)));
      }}
      onTitleCommitted={(sid, newTitle) => {
        setSessions((prev) =>
          prev.map((s) => (s.id === sid ? { ...s, opportunity_title: newTitle } : s))
        );
      }}
      onSessionResolved={(sess) => {
        setSessions((prev) => {
          if (prev.some((s) => s.id === sess.id)) return prev;
          return [sess, ...prev];
        });
      }}
      onSessionDeleted={(sid) => {
        setSessions((prev) => prev.filter((s) => s.id !== sid));
      }}
      onSessionArchived={(sid) => {
        setSessions((prev) =>
          prev.map((s) => (s.id === sid ? { ...s, status: 'archived' } : s))
        );
      }}
      draftMapRef={draftMapRef}
    />
  );
}
