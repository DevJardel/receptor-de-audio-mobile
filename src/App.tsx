import React, { useState, useEffect, useCallback, useRef } from "react";
import { AudioItem, AppMode } from "./types";
import { ReceiverView } from "./components/ReceiverView";
import { MobileSenderView } from "./components/MobileSenderView";
import { QRCodeModal } from "./components/QRCodeModal";
import { AIAnalysisModal } from "./components/AIAnalysisModal";
import LoginView from "./components/LoginView";
import { playNotificationChime } from "./utils/audioHelpers";
import { Radio, AlertCircle } from "lucide-react";

export default function App() {
  // Authentication state
  const [authToken, setAuthToken] = useState<string | null>(() => {
    if (typeof window !== "undefined") {
      return localStorage.getItem("authToken");
    }
    return null;
  });
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(false);

  // Read URL query params for mode and room
  const getInitialState = () => {
    if (typeof window === "undefined") {
      return { initialMode: "receiver" as AppMode, initialRoom: "demo-recepcao" };
    }
    const params = new URLSearchParams(window.location.search);
    const modeParam = params.get("mode");
    const roomParam = params.get("room");

    return {
      initialMode: (modeParam === "sender" ? "sender" : "receiver") as AppMode,
      initialRoom: roomParam && roomParam.trim() ? roomParam.trim() : "demo-recepcao",
    };
  };

  const { initialMode, initialRoom } = getInitialState();

  const [mode, setMode] = useState<AppMode>(initialMode);
  const [roomId, setRoomId] = useState<string>(initialRoom);
  const [audios, setAudios] = useState<AudioItem[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Modals
  const [isQRModalOpen, setIsQRModalOpen] = useState(false);
  const [isAIModalOpen, setIsAIModalOpen] = useState(false);
  const [selectedAudioForAI, setSelectedAudioForAI] = useState<AudioItem | null>(null);

  // AI loading indicators
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [isSummarizing, setIsSummarizing] = useState(false);

  // Notification Toast for new incoming audio
  const [newAudioToast, setNewAudioToast] = useState<{ message: string; title: string } | null>(null);

  const prevAudiosCountRef = useRef<number>(0);
  const eventSourceRef = useRef<EventSource | null>(null);

  // Helper to add auth token to fetch headers
  const fetchWithAuth = useCallback(
    async (url: string, options: RequestInit = {}) => {
      const headers = { ...options.headers } as Record<string, string>;
      if (authToken) {
        headers["Authorization"] = `Bearer ${authToken}`;
      }
      return fetch(url, { ...options, headers });
    },
    [authToken]
  );

  // Check if authentication is required and valid
  useEffect(() => {
    const checkAuth = async () => {
      try {
        const res = await fetch("/api/auth/verify", {
          headers: authToken ? { "Authorization": `Bearer ${authToken}` } : {},
        });
        const data = await res.json();

        if (!data.authenticated) {
          // Auth required and token invalid
          if (authToken) {
            localStorage.removeItem("authToken");
            setAuthToken(null);
          }
          setNeedsAuth(true);
        } else {
          // Already authenticated or no auth needed
          setNeedsAuth(false);
        }
      } catch (err) {
        console.warn("Error checking auth:", err);
        // Assume needs auth on error
        setNeedsAuth(true);
      } finally {
        setIsCheckingAuth(false);
      }
    };

    checkAuth();
  }, [authToken]);

  // Handle login
  const handleLogin = (token: string) => {
    localStorage.setItem("authToken", token);
    setAuthToken(token);
    setNeedsAuth(false);
  };

  // Fetch audios from server
  const fetchAudios = useCallback(
    async (isSilent = false) => {
      try {
        if (!isSilent) setIsRefreshing(true);
        const res = await fetchWithAuth(`/api/audios?roomId=${encodeURIComponent(roomId)}`);
        if (res.ok) {
          const data = await res.json();
          const incomingList: AudioItem[] = data.audios || [];

          // Check if a new audio arrived (for chime & toast)
          if (incomingList.length > prevAudiosCountRef.current && prevAudiosCountRef.current > 0) {
            const newest = incomingList[0];
            playNotificationChime();
            setNewAudioToast({
              title: newest.title,
              message: `Novo áudio recebido de ${newest.senderName}!`,
            });
            setTimeout(() => setNewAudioToast(null), 5000);
          }

          prevAudiosCountRef.current = incomingList.length;
          setAudios(incomingList);

          // Keep selected audio in sync if open in AI modal
          if (selectedAudioForAI) {
            const updated = incomingList.find((a) => a.id === selectedAudioForAI.id);
            if (updated) setSelectedAudioForAI(updated);
          }
        }
      } catch (err) {
        console.warn("Failed to fetch audios:", err);
      } finally {
        if (!isSilent) setIsRefreshing(false);
      }
    },
    [roomId, selectedAudioForAI, fetchWithAuth]
  );

  // Initial fetch and periodic sync
  useEffect(() => {
    fetchAudios(false);
    const interval = setInterval(() => {
      fetchAudios(true);
    }, 4000);

    return () => clearInterval(interval);
  }, [fetchAudios]);

  // SSE real-time listener for incoming recordings
  useEffect(() => {
    if (eventSourceRef.current) {
      eventSourceRef.current.close();
    }

    try {
      const sse = new EventSource(`/api/events?roomId=${encodeURIComponent(roomId)}`);
      eventSourceRef.current = sse;

      sse.addEventListener("new_audio", (event) => {
        try {
          const data = JSON.parse(event.data);
          const newAudio: AudioItem = data.audio;
          playNotificationChime();
          setNewAudioToast({
            title: newAudio.title,
            message: data.message || `Novo áudio recebido de ${newAudio.senderName}!`,
          });
          setTimeout(() => setNewAudioToast(null), 5000);
          fetchAudios(true);
        } catch (e) {
          console.error(e);
        }
      });

      sse.addEventListener("audio_updated", () => {
        fetchAudios(true);
      });

      sse.addEventListener("audio_deleted", () => {
        fetchAudios(true);
      });

      sse.addEventListener("audios_cleared", () => {
        fetchAudios(true);
      });
    } catch (err) {
      console.warn("SSE not available, falling back to polling", err);
    }

    return () => {
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
      }
    };
  }, [roomId, fetchAudios]);

  // Delete single audio
  const handleDeleteAudio = async (id: string) => {
    if (!confirm("Tem certeza que deseja excluir esta gravação?")) return;
    try {
      await fetchWithAuth(`/api/audios/${id}`, { method: "DELETE" });
      setAudios((prev) => prev.filter((a) => a.id !== id));
      if (selectedAudioForAI?.id === id) {
        setIsAIModalOpen(false);
        setSelectedAudioForAI(null);
      }
    } catch (e) {
      console.error(e);
    }
  };

  // Clear all audios
  const handleClearAllAudios = async () => {
    if (!confirm("Deseja apagar todos os áudios desta sessão?")) return;
    try {
      await fetchWithAuth(`/api/audios?roomId=${encodeURIComponent(roomId)}`, { method: "DELETE" });
      setAudios([]);
    } catch (e) {
      console.error(e);
    }
  };

  // Mark an audio as played (drives the auto-play queue: once played it
  // won't be picked up again as "pending", so each device's message is
  // played exactly once, in arrival order).
  const handleMarkPlayed = async (audioId: string) => {
    setAudios((prev) =>
      prev.map((a) => (a.id === audioId ? { ...a, played: true } : a))
    );
    try {
      await fetchWithAuth(`/api/audios/${audioId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ played: true }),
      });
    } catch (e) {
      console.error("Erro ao marcar áudio como reproduzido:", e);
    }
  };

  // Toggle favorite
  const handleToggleFavorite = async (audio: AudioItem) => {
    try {
      const nextFavorite = !audio.isFavorite;
      setAudios((prev) =>
        prev.map((a) => (a.id === audio.id ? { ...a, isFavorite: nextFavorite } : a))
      );
      await fetchWithAuth(`/api/audios/${audio.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isFavorite: nextFavorite }),
      });
    } catch (e) {
      console.error(e);
    }
  };

  // AI Transcribe
  const handleTranscribeAudio = async (audioId: string) => {
    try {
      setIsTranscribing(true);
      const res = await fetchWithAuth("/api/ai/transcribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ audioId, language: "pt-BR" }),
      });

      if (res.ok) {
        const data = await res.json();
        setAudios((prev) =>
          prev.map((a) => (a.id === audioId ? { ...a, transcription: data.transcription } : a))
        );
        if (selectedAudioForAI?.id === audioId) {
          setSelectedAudioForAI((prev) =>
            prev ? { ...prev, transcription: data.transcription } : null
          );
        }
      }
    } catch (err) {
      console.error("Erro na transcrição:", err);
    } finally {
      setIsTranscribing(false);
    }
  };

  // AI Summarize
  const handleSummarizeAudio = async (audioId: string) => {
    try {
      setIsSummarizing(true);
      const res = await fetchWithAuth("/api/ai/summarize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ audioId }),
      });

      if (res.ok) {
        const data = await res.json();
        setAudios((prev) =>
          prev.map((a) =>
            a.id === audioId
              ? {
                  ...a,
                  summary: data.summary,
                  sentiment: data.sentiment,
                  actionItems: data.actionItems,
                  title: data.suggestedTitle || a.title,
                }
              : a
          )
        );
        if (selectedAudioForAI?.id === audioId) {
          setSelectedAudioForAI((prev) =>
            prev
              ? {
                  ...prev,
                  summary: data.summary,
                  sentiment: data.sentiment,
                  actionItems: data.actionItems,
                  title: data.suggestedTitle || prev.title,
                }
              : null
          );
        }
      }
    } catch (err) {
      console.error("Erro no resumo:", err);
    } finally {
      setIsSummarizing(false);
    }
  };

  const handleOpenAIModal = (audio: AudioItem) => {
    setSelectedAudioForAI(audio);
    setIsAIModalOpen(true);
  };

  // Show login screen if checking auth or auth is required
  if (isCheckingAuth) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-blue-50 to-indigo-100">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-indigo-600 mx-auto mb-4"></div>
          <p className="text-gray-600">Carregando...</p>
        </div>
      </div>
    );
  }

  if (needsAuth) {
    return <LoginView onLogin={handleLogin} />;
  }

  return (
    <div className="min-h-screen bg-[#050505] text-[#e0e0e0] relative selection:bg-cyan-500/30 selection:text-cyan-200">
      {/* Toast Notification for incoming live audio */}
      {newAudioToast && (
        <div className="fixed top-5 right-5 z-50 bg-[#0a0a0a] border border-cyan-500/50 text-white p-4 rounded-2xl shadow-[0_0_25px_rgba(34,211,238,0.25)] flex items-center gap-3 animate-in slide-in-from-top-4 fade-in duration-300 max-w-sm">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-cyan-500 to-blue-600 text-black flex items-center justify-center shrink-0 shadow-md">
            <Radio className="w-5 h-5 animate-pulse" />
          </div>
          <div>
            <p className="text-xs font-bold text-cyan-400 font-mono uppercase tracking-wide">
              {newAudioToast.message}
            </p>
            <p className="text-xs font-medium text-gray-200 truncate">
              "{newAudioToast.title}"
            </p>
          </div>
        </div>
      )}

      {/* Main View Router: Receiver (Desktop/Tablet) vs Sender (Mobile) */}
      {mode === "receiver" ? (
        <ReceiverView
          audios={audios}
          roomId={roomId}
          onChangeRoom={(newRoom) => setRoomId(newRoom)}
          onOpenQRModal={() => setIsQRModalOpen(true)}
          onSwitchToSender={() => setMode("sender")}
          onDeleteAudio={handleDeleteAudio}
          onClearAllAudios={handleClearAllAudios}
          onToggleFavorite={handleToggleFavorite}
          onMarkPlayed={handleMarkPlayed}
          onTranscribeAudio={handleTranscribeAudio}
          onSummarizeAudio={handleSummarizeAudio}
          onOpenAIModal={handleOpenAIModal}
          isTranscribing={isTranscribing}
          isSummarizing={isSummarizing}
          onRefresh={() => fetchAudios(false)}
          isRefreshing={isRefreshing}
        />
      ) : (
        <MobileSenderView
          roomId={roomId}
          onSwitchToReceiver={() => setMode("receiver")}
          authToken={authToken}
        />
      )}

      {/* QR Code Modal for Phone Pairing */}
      <QRCodeModal
        isOpen={isQRModalOpen}
        onClose={() => setIsQRModalOpen(false)}
        roomId={roomId}
      />

      {/* AI Deep Analysis & Transcription Modal */}
      <AIAnalysisModal
        isOpen={isAIModalOpen}
        onClose={() => setIsAIModalOpen(false)}
        audio={selectedAudioForAI}
        onTranscribe={handleTranscribeAudio}
        onSummarize={handleSummarizeAudio}
        isTranscribing={isTranscribing}
        isSummarizing={isSummarizing}
      />
    </div>
  );
}
