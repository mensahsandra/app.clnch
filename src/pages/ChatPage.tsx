import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import UnifiedChatWorkspace from '../components/UnifiedChatWorkspace';
import { useOpportunities } from '../context/OpportunitiesContext';

export default function ChatPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { opportunities } = useOpportunities();
  const [geminiConfigured, setGeminiConfigured] = useState(false);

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

  const effectiveSessionId = id || opportunities[0]?.id || null;

  return (
    <UnifiedChatWorkspace
      sessionId={effectiveSessionId}
      mode="standalone"
      geminiConfigured={geminiConfigured}
      onNewChat={() => navigate('/chats?new=1')}
      onSelectSession={(sid) => navigate(`/chat/${encodeURIComponent(sid)}`)}
      onBackToAllChats={(activeSessionId) => {
        if (activeSessionId) {
          navigate(`/chats?id=${encodeURIComponent(activeSessionId)}`);
        } else {
          navigate('/chats');
        }
      }}
    />
  );
}
