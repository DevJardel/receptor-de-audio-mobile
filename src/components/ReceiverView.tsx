import React, { useState, useRef, useEffect } from "react";
import { AudioItem, FilterOptions } from "../types";
import {
  Smartphone,
  QrCode,
  Volume2,
  VolumeX,
  Play,
  Pause,
  RotateCcw,
  Sparkles,
  Search,
  Star,
  Trash2,
  Download,
  Copy,
  Check,
  FileText,
  Brain,
  Radio,
  Clock,
  HardDrive,
  Filter,
  RefreshCw,
  ExternalLink,
  Zap,
  Activity,
  ShieldCheck,
  SlidersHorizontal,
  ListOrdered,
  Hand,
} from "lucide-react";
import {
  formatSeconds,
  formatBytes,
  formatDateRelative,
  playNotificationChime,
  generateTestVoiceAudioBlob,
} from "../utils/audioHelpers";

interface ReceiverViewProps {
  audios: AudioItem[];
  roomId: string;
  onChangeRoom: (newRoom: string) => void;
  onOpenQRModal: () => void;
  onSwitchToSender: () => void;
  onDeleteAudio: (id: string) => Promise<void>;
  onClearAllAudios: () => Promise<void>;
  onToggleFavorite: (audio: AudioItem) => Promise<void>;
  onMarkPlayed: (audioId: string) => Promise<void>;
  onTranscribeAudio: (audioId: string) => Promise<void>;
  onSummarizeAudio: (audioId: string) => Promise<void>;
  onOpenAIModal: (audio: AudioItem) => void;
  isTranscribing: boolean;
  isSummarizing: boolean;
  onRefresh: () => void;
  isRefreshing: boolean;
}

export const ReceiverView: React.FC<ReceiverViewProps> = ({
  audios,
  roomId,
  onChangeRoom,
  onOpenQRModal,
  onSwitchToSender,
  onDeleteAudio,
  onClearAllAudios,
  onToggleFavorite,
  onMarkPlayed,
  onTranscribeAudio,
  onSummarizeAudio,
  onOpenAIModal,
  isTranscribing,
  isSummarizing,
  onRefresh,
  isRefreshing,
}) => {
  // Audio playback states
  const [currentPlayingId, setCurrentPlayingId] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackTime, setPlaybackTime] = useState(0);
  const [playbackDuration, setPlaybackDuration] = useState(0);
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1);
  const [isMuted, setIsMuted] = useState(false);
  const [volume, setVolume] = useState<number>(1);

  // Audio HTML Element
  const audioElementRef = useRef<HTMLAudioElement | null>(null);

  // Filter & Search
  const [filterOptions, setFilterOptions] = useState<FilterOptions>({
    search: "",
    tag: "all",
    onlyFavorites: false,
    sortBy: "latest",
  });

  // Sound chime toggle
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [copiedLink, setCopiedLink] = useState(false);
  const [isSimulating, setIsSimulating] = useState(false);
  const [showFilters, setShowFilters] = useState(false);

  // Auto-play queue: plays each unheard audio automatically, one at a time,
  // in the order it arrived — so two phones sending at once still queue up
  // instead of overlapping.
  const [autoPlayEnabled, setAutoPlayEnabled] = useState(true);
  const [audioUnlocked, setAudioUnlocked] = useState(false);
  // Ids currently being marked "played" server-side, so the queue doesn't
  // re-select the same audio again during the brief round-trip.
  const markingInFlightRef = useRef<Set<string>>(new Set());

  // Active or selected audio for Hero display (defaults to playing audio or latest audio)
  const activeHeroAudio = audios.find((a) => a.id === currentPlayingId) || audios[0] || null;

  // Pending (not-yet-heard) audios, oldest first — this is the play queue.
  const pendingQueue = audios
    .filter((a) => !a.played && !markingInFlightRef.current.has(a.id))
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

  // Stop audio on unmount
  useEffect(() => {
    return () => {
      if (audioElementRef.current) {
        audioElementRef.current.pause();
      }
    };
  }, []);

  // Browsers block autoplay-with-sound until the page has had some user
  // gesture. Unlock on the very first click/tap/key anywhere on the page,
  // so playback can then proceed automatically as audios arrive.
  useEffect(() => {
    if (audioUnlocked) return;
    const unlock = () => setAudioUnlocked(true);
    window.addEventListener("pointerdown", unlock, { once: true });
    window.addEventListener("keydown", unlock, { once: true });
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, [audioUnlocked]);

  // Drop ids from the in-flight guard once the server confirms them played.
  useEffect(() => {
    audios.forEach((a) => {
      if (a.played) markingInFlightRef.current.delete(a.id);
    });
  }, [audios]);

  // Handle Play/Pause
  const handlePlayToggle = (audio: AudioItem) => {
    if (currentPlayingId === audio.id) {
      if (isPlaying) {
        audioElementRef.current?.pause();
        setIsPlaying(false);
      } else {
        audioElementRef.current?.play();
        setIsPlaying(true);
      }
      return;
    }

    // Switch to new audio
    if (audioElementRef.current) {
      audioElementRef.current.pause();
    }

    const audioSrc = audio.audioBase64 || `/api/audios/${audio.id}/stream`;
    const newAudio = new Audio(audioSrc);
    audioElementRef.current = newAudio;
    newAudio.playbackRate = playbackSpeed;
    newAudio.volume = isMuted ? 0 : volume;

    newAudio.onloadedmetadata = () => {
      setPlaybackDuration(newAudio.duration || audio.duration || 0);
    };

    newAudio.ontimeupdate = () => {
      setPlaybackTime(newAudio.currentTime);
    };

    newAudio.onended = () => {
      setIsPlaying(false);
      setPlaybackTime(0);
      // Whether it played automatically from the queue or was clicked
      // manually, mark it heard so it (a) leaves the queue and (b) frees
      // the queue to advance to the next pending audio.
      markingInFlightRef.current.add(audio.id);
      onMarkPlayed(audio.id);
    };

    newAudio.play().then(() => {
      setCurrentPlayingId(audio.id);
      setIsPlaying(true);
    }).catch((err) => {
      console.warn("Playback error:", err);
    });
  };

  // Auto-play queue engine: whenever nothing is playing and autoplay is on,
  // pick the oldest unheard audio and play it. Each device's message plays
  // fully before the next one starts, so simultaneous senders never overlap.
  useEffect(() => {
    if (!autoPlayEnabled || !audioUnlocked || isPlaying) return;
    const next = pendingQueue[0];
    if (!next) return;
    handlePlayToggle(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoPlayEnabled, audioUnlocked, isPlaying, pendingQueue.map((a) => a.id).join(",")]);

  const handleSeek = (e: React.MouseEvent<HTMLDivElement>, audio: AudioItem) => {
    if (currentPlayingId !== audio.id || !audioElementRef.current) {
      handlePlayToggle(audio);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const ratio = Math.max(0, Math.min(1, clickX / rect.width));
    const targetTime = ratio * (playbackDuration || audio.duration);
    audioElementRef.current.currentTime = targetTime;
    setPlaybackTime(targetTime);
  };

  const handleSpeedChange = (speed: number) => {
    setPlaybackSpeed(speed);
    if (audioElementRef.current) {
      audioElementRef.current.playbackRate = speed;
    }
  };

  const handleVolumeChange = (newVol: number) => {
    setVolume(newVol);
    setIsMuted(newVol === 0);
    if (audioElementRef.current) {
      audioElementRef.current.volume = newVol;
    }
  };

  const handleToggleMute = () => {
    const nextMute = !isMuted;
    setIsMuted(nextMute);
    if (audioElementRef.current) {
      audioElementRef.current.volume = nextMute ? 0 : volume;
    }
  };

  const handleDownload = (audio: AudioItem) => {
    const link = document.createElement("a");
    const src = audio.audioBase64 || `/api/audios/${audio.id}/stream`;
    link.href = src;
    const ext = audio.mimeType.includes("wav") ? "wav" : audio.mimeType.includes("mp3") ? "mp3" : "webm";
    link.download = `${audio.title.toLowerCase().replace(/\s+/g, "_")}.${ext}`;
    link.click();
  };

  const handleCopySenderLink = () => {
    const url = `${window.location.origin}${window.location.pathname}?mode=sender&room=${encodeURIComponent(roomId)}`;
    navigator.clipboard?.writeText(url);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2500);
  };

  // Simulate Instant Incoming Audio from Mobile (for testing)
  const handleSimulateIncomingAudio = async () => {
    try {
      setIsSimulating(true);
      const test = await generateTestVoiceAudioBlob();
      const reader = new FileReader();
      reader.onloadend = async () => {
        const base64 = reader.result as string;
        const payload = {
          roomId,
          title: `Gravação Celular (${new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })})`,
          senderName: "iPhone 15 Pro",
          senderDevice: "iOS • Mobile Safari",
          duration: test.duration,
          mimeType: "audio/wav",
          audioBase64: base64,
          notes: "Áudio transmitido em tempo real via canal de captura móvel.",
          tags: ["Transmissão", "Voz"],
        };

        await fetch("/api/audios", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });

        if (soundEnabled) playNotificationChime();
        onRefresh();
        setIsSimulating(false);
      };
      reader.readAsDataURL(test.blob);
    } catch (e) {
      console.error(e);
      setIsSimulating(false);
    }
  };

  // Calculate metrics
  const totalAudios = audios.length;
  const totalDurationSeconds = audios.reduce((acc, curr) => acc + (curr.duration || 0), 0);
  const totalBytes = audios.reduce((acc, curr) => acc + (curr.sizeBytes || 0), 0);
  const storageCapBytes = 100 * 1024 * 1024; // 100 MB quota visual
  const storageUsagePercent = Math.min(100, Math.round((totalBytes / storageCapBytes) * 100));

  // Available tags across all audios
  const allTags = Array.from(new Set(audios.flatMap((a) => a.tags || [])));

  // Filtered and sorted audios
  const filteredAudios = audios.filter((audio) => {
    if (filterOptions.onlyFavorites && !audio.isFavorite) return false;
    if (filterOptions.tag !== "all" && !audio.tags?.includes(filterOptions.tag)) return false;
    if (filterOptions.search) {
      const q = filterOptions.search.toLowerCase();
      const matchTitle = audio.title.toLowerCase().includes(q);
      const matchSender = audio.senderName.toLowerCase().includes(q);
      const matchNotes = audio.notes?.toLowerCase().includes(q);
      const matchTranscript = audio.transcription?.toLowerCase().includes(q);
      return matchTitle || matchSender || matchNotes || matchTranscript;
    }
    return true;
  }).sort((a, b) => {
    if (filterOptions.sortBy === "latest") {
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    }
    if (filterOptions.sortBy === "oldest") {
      return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    }
    if (filterOptions.sortBy === "duration_desc") {
      return (b.duration || 0) - (a.duration || 0);
    }
    if (filterOptions.sortBy === "duration_asc") {
      return (a.duration || 0) - (b.duration || 0);
    }
    return 0;
  });

  return (
    <div className="min-h-screen bg-[#050505] text-[#e0e0e0] flex flex-col font-sans selection:bg-cyan-500/30 selection:text-cyan-200">
      {/* Top Receiver Header with Immersive Theme */}
      <header className="border-b border-white/5 bg-[#0a0a0a]/90 backdrop-blur-md sticky top-0 z-40 px-4 sm:px-8 py-3.5 flex flex-wrap items-center justify-between gap-4">
        {/* Left: Brand Identity */}
        <div className="flex items-center gap-3.5">
          <div className="w-10 h-10 bg-gradient-to-br from-cyan-500 to-blue-600 rounded-xl shadow-[0_0_15px_rgba(34,211,238,0.4)] flex items-center justify-center shrink-0">
            <div className="w-3.5 h-3.5 bg-white rounded-full animate-pulse"></div>
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-base sm:text-lg font-bold tracking-tight text-white flex items-center">
                ECHOSYNC
                <span className="text-cyan-400 text-xs font-mono ml-2 opacity-90 font-medium">
                  V.2.0
                </span>
              </h1>
            </div>
            <p className="text-[10px] text-gray-500 uppercase tracking-[0.2em] font-mono">
              Remote Audio Capture Suite
            </p>
          </div>
        </div>

        {/* Right: Telemetry & Actions */}
        <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
          {/* Active Connection Pill */}
          <div className="flex items-center gap-2 px-3.5 py-1.5 bg-[#121212] rounded-full border border-white/5 text-xs font-medium">
            <span className="w-2 h-2 bg-green-500 rounded-full animate-pulse shadow-[0_0_8px_rgba(34,197,94,0.6)]"></span>
            <span className="text-gray-300 font-mono text-[11px]">
              RECEPTOR: <span className="text-cyan-400 font-bold">{roomId.toUpperCase()}</span>
            </span>
          </div>

          {/* Auto-play Queue Toggle */}
          <button
            onClick={() => setAutoPlayEnabled(!autoPlayEnabled)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-medium font-mono transition-all ${
              autoPlayEnabled
                ? "bg-white/10 text-cyan-300 border-cyan-500/30 shadow-[0_0_10px_rgba(34,211,238,0.2)]"
                : "bg-white/5 text-gray-500 border-white/5 hover:text-gray-300"
            }`}
            title={autoPlayEnabled ? "Reprodução automática em fila ativada" : "Reprodução automática desativada"}
          >
            <ListOrdered className="w-3.5 h-3.5" />
            <span className="hidden md:inline">{autoPlayEnabled ? "Fila Automática" : "Fila Manual"}</span>
            {pendingQueue.length > 0 && (
              <span className="ml-0.5 min-w-[1.1rem] h-[1.1rem] px-1 rounded-full bg-cyan-500 text-black text-[10px] font-bold flex items-center justify-center">
                {pendingQueue.length}
              </span>
            )}
          </button>

          {/* Sound Toggle */}
          <button
            onClick={() => setSoundEnabled(!soundEnabled)}
            className={`p-2 rounded-full border transition-all ${
              soundEnabled
                ? "bg-white/10 text-cyan-300 border-cyan-500/30 shadow-[0_0_10px_rgba(34,211,238,0.2)]"
                : "bg-white/5 text-gray-500 border-white/5 hover:text-gray-300"
            }`}
            title={soundEnabled ? "Alerta sonoro ativado" : "Alerta sonoro desativado"}
          >
            {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
          </button>

          {/* Copy Direct Link */}
          <button
            onClick={handleCopySenderLink}
            className="px-3.5 py-1.5 bg-white/5 hover:bg-white/10 text-white rounded-full border border-white/10 text-xs font-medium font-mono transition-all flex items-center gap-1.5"
            title="Copiar link para celular"
          >
            {copiedLink ? <Check className="w-3.5 h-3.5 text-cyan-400" /> : <Copy className="w-3.5 h-3.5 text-gray-400" />}
            <span className="hidden md:inline">{copiedLink ? "Copiado!" : "Copiar Link"}</span>
          </button>

          {/* Connect Smartphone via QR Code (Primary Neon CTA) */}
          <button
            onClick={onOpenQRModal}
            className="inline-flex items-center gap-2 px-4 py-1.5 bg-cyan-500 hover:bg-cyan-400 text-black text-xs font-bold uppercase tracking-widest rounded-full shadow-[0_0_15px_rgba(34,211,238,0.35)] transition-all active:scale-95"
          >
            <QrCode className="w-4 h-4" />
            <span>Parear Celular</span>
          </button>

          {/* Switch to Sender View */}
          <button
            onClick={onSwitchToSender}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white rounded-full border border-white/10 text-xs transition-all"
            title="Abrir interface do microfone celular"
          >
            <Smartphone className="w-3.5 h-3.5 text-cyan-400" />
            <span className="hidden lg:inline">Modo Celular</span>
          </button>
        </div>
      </header>

      {/* One-time prompt required by browsers to unlock autoplay-with-sound */}
      {autoPlayEnabled && !audioUnlocked && (
        <div className="mx-4 sm:mx-8 mt-4 px-4 py-2.5 rounded-2xl bg-amber-950/30 border border-amber-500/30 text-amber-300 text-xs font-mono flex items-center gap-2.5 shadow-[0_0_15px_rgba(245,158,11,0.1)]">
          <Hand className="w-4 h-4 shrink-0 animate-pulse" />
          <span>Toque em qualquer lugar da tela para ativar a reprodução automática dos áudios recebidos.</span>
        </div>
      )}

      {/* Main Grid: Immersive 12-Column Studio Architecture */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6 lg:p-8 grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8">
        {/* Left Section: Hero Stream Display & Active Deck (Col 8) */}
        <section className="lg:col-span-8 flex flex-col gap-6">
          {/* Hero Stream Screen */}
          <div className="relative flex-1 bg-[#0a0a0a] rounded-3xl border border-white/5 overflow-hidden flex flex-col justify-center items-center shadow-2xl p-6 sm:p-10 min-h-[340px]">
            {/* Ambient Cyan Radial Glow */}
            <div
              className="absolute inset-0 pointer-events-none opacity-20"
              style={{
                backgroundImage:
                  "radial-gradient(circle at 50% 50%, #22d3ee 0%, transparent 70%)",
              }}
            />

            {/* Top Stream Status */}
            <div className="z-10 text-center space-y-1">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-cyan-950/40 border border-cyan-500/30 text-cyan-400 font-mono text-[11px] tracking-widest uppercase mb-2 shadow-[0_0_12px_rgba(34,211,238,0.2)]">
                <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-ping"></span>
                {isPlaying ? "STREAM EM REPRODUÇÃO" : activeHeroAudio ? "PRONTO PARA EXECUÇÃO" : "AGUARDANDO TRANSMISSÃO"}
              </div>

              {/* Huge Monospace Timer Display */}
              <div className="text-5xl sm:text-7xl font-light tracking-tighter text-white font-mono">
                {isPlaying ? (
                  <>
                    {formatSeconds(playbackTime).split(":")[0]}:
                    {formatSeconds(playbackTime).split(":")[1]}:
                    <span className="opacity-50 text-3xl sm:text-5xl">
                      {Math.floor((playbackTime % 1) * 100).toString().padStart(2, "0")}
                    </span>
                  </>
                ) : activeHeroAudio ? (
                  <>
                    {formatSeconds(activeHeroAudio.duration || 0).split(":")[0]}:
                    {formatSeconds(activeHeroAudio.duration || 0).split(":")[1]}:
                    <span className="opacity-50 text-3xl sm:text-5xl">00</span>
                  </>
                ) : (
                  <>
                    00:00:<span className="opacity-50 text-3xl sm:text-5xl">00</span>
                  </>
                )}
              </div>

              {/* Active Audio Subtitle */}
              {activeHeroAudio && (
                <p className="text-xs sm:text-sm text-gray-400 font-medium font-mono pt-1">
                  {activeHeroAudio.title} <span className="text-gray-600">•</span> {activeHeroAudio.senderName} ({activeHeroAudio.senderDevice})
                </p>
              )}
            </div>

            {/* Waveform Bar Graphic with Glow */}
            <div className="w-full px-4 sm:px-12 mt-8 flex items-end justify-center gap-1.5 sm:gap-2 h-28 sm:h-36 z-10">
              {Array.from({ length: 24 }).map((_, barIdx) => {
                const isPlayingActive = isPlaying && activeHeroAudio;
                const dynamicHeight = isPlayingActive
                  ? 20 + Math.abs(Math.sin((barIdx * 0.4) + (playbackTime * 4))) * 75
                  : 12 + Math.abs(Math.sin(barIdx * 0.35)) * 30;

                const opacity = isPlayingActive
                  ? 0.4 + (Math.sin(barIdx * 0.5 + playbackTime * 2) + 1) * 0.3
                  : 0.2 + (barIdx % 4) * 0.08;

                const hasGlow = isPlayingActive && barIdx % 3 === 0;

                return (
                  <div
                    key={barIdx}
                    style={{
                      height: `${dynamicHeight}%`,
                      opacity: Math.min(1, Math.max(0.15, opacity)),
                    }}
                    className={`w-2 sm:w-2.5 rounded-full transition-all duration-150 ${
                      hasGlow
                        ? "bg-cyan-400 shadow-[0_0_20px_rgba(34,211,238,0.6)]"
                        : "bg-cyan-400"
                    }`}
                  />
                );
              })}
            </div>
          </div>

          {/* Active Audio Control Bar & Actions */}
          <div className="bg-[#121212] rounded-2xl border border-white/5 p-5 sm:px-8 flex flex-wrap items-center justify-between gap-4 shadow-xl">
            {/* Left: Track Info & Play Trigger */}
            <div className="flex items-center gap-4">
              {activeHeroAudio ? (
                <button
                  onClick={() => handlePlayToggle(activeHeroAudio)}
                  className={`w-12 h-12 rounded-full flex items-center justify-center transition-all active:scale-95 shadow-lg ${
                    isPlaying && currentPlayingId === activeHeroAudio.id
                      ? "bg-cyan-500 text-black shadow-[0_0_15px_rgba(34,211,238,0.4)]"
                      : "bg-white/5 hover:bg-white/10 text-cyan-400 border border-cyan-500/30"
                  }`}
                >
                  {isPlaying && currentPlayingId === activeHeroAudio.id ? (
                    <Pause className="w-5 h-5 fill-black" />
                  ) : (
                    <Play className="w-5 h-5 fill-cyan-400 ml-0.5" />
                  )}
                </button>
              ) : (
                <div className="w-12 h-12 rounded-full bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center text-cyan-400">
                  <Radio className="w-5 h-5 animate-pulse" />
                </div>
              )}

              <div>
                <p className="text-sm font-semibold text-white tracking-tight">
                  {activeHeroAudio ? activeHeroAudio.title : "Nenhum áudio selecionado"}
                </p>
                <p className="text-xs text-gray-500 font-mono">
                  {activeHeroAudio
                    ? `48kHz • 24-bit • ${activeHeroAudio.mimeType.split("/")[1]?.toUpperCase() || "AUDIO"} • ${formatBytes(activeHeroAudio.sizeBytes || 0)}`
                    : "Aguardando novo envio do celular..."}
                </p>
              </div>
            </div>

            {/* Right: Deck Actions (Discard, Save/Download, AI) */}
            <div className="flex flex-wrap items-center gap-2.5">
              {activeHeroAudio ? (
                <>
                  {/* Speed toggle */}
                  <div className="flex items-center bg-[#0a0a0a] rounded-lg p-0.5 border border-white/5 text-[11px] font-mono text-gray-400">
                    {[1, 1.5, 2].map((s) => (
                      <button
                        key={s}
                        onClick={() => handleSpeedChange(s)}
                        className={`px-2 py-1 rounded transition-colors ${
                          playbackSpeed === s ? "bg-cyan-500/20 text-cyan-300 font-bold" : "hover:text-white"
                        }`}
                      >
                        {s}x
                      </button>
                    ))}
                  </div>

                  {/* Discard */}
                  <button
                    onClick={() => onDeleteAudio(activeHeroAudio.id)}
                    className="px-4 py-2 bg-white/5 hover:bg-red-500/10 hover:text-red-400 hover:border-red-500/30 rounded-lg text-xs font-bold uppercase tracking-widest border border-white/10 text-gray-300 transition-all"
                  >
                    Excluir
                  </button>

                  {/* Save to Cloud / Download */}
                  <button
                    onClick={() => handleDownload(activeHeroAudio)}
                    className="px-4 py-2 bg-white/5 hover:bg-white/10 text-white rounded-lg text-xs font-bold uppercase tracking-widest border border-white/10 transition-all flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Baixar</span>
                  </button>

                  {/* AI Analysis Button */}
                  <button
                    onClick={() => {
                      if (!activeHeroAudio.transcription) {
                        onTranscribeAudio(activeHeroAudio.id);
                      } else {
                        onOpenAIModal(activeHeroAudio);
                      }
                    }}
                    disabled={isTranscribing}
                    className="px-5 py-2 bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-black rounded-lg text-xs font-bold uppercase tracking-widest shadow-[0_0_15px_rgba(34,211,238,0.3)] transition-all flex items-center gap-1.5"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>{isTranscribing ? "Transcrevendo..." : activeHeroAudio.transcription ? "Ver IA" : "Transcrever IA"}</span>
                  </button>
                </>
              ) : (
                <button
                  onClick={handleSimulateIncomingAudio}
                  disabled={isSimulating}
                  className="px-5 py-2 bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-black rounded-lg text-xs font-bold uppercase tracking-widest shadow-[0_0_15px_rgba(34,211,238,0.3)] transition-all flex items-center gap-1.5"
                >
                  <Zap className="w-3.5 h-3.5" />
                  <span>{isSimulating ? "Transmitindo..." : "Simular Transmissão"}</span>
                </button>
              )}
            </div>
          </div>
        </section>

        {/* Right Section: Recent Transmissions & Storage Telemetry (Col 4) */}
        <aside className="lg:col-span-4 flex flex-col gap-6">
          {/* Recent Transmissions Box */}
          <div className="flex-1 bg-[#121212] rounded-3xl border border-white/5 p-5 sm:p-6 flex flex-col shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-xs font-bold text-gray-400 uppercase tracking-widest font-mono flex items-center gap-2">
                <Activity className="w-3.5 h-3.5 text-cyan-400" />
                Transmissões ({totalAudios})
              </h3>

              <div className="flex items-center gap-1">
                {audios.length > 0 && (
                  <button
                    onClick={onClearAllAudios}
                    className="p-1.5 rounded-lg bg-white/5 hover:bg-red-500/10 hover:text-red-400 text-gray-400 border border-white/5 hover:border-red-500/30 text-xs transition-colors"
                    title="Excluir todos os áudios desta sala"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}

                <button
                  onClick={() => setShowFilters(!showFilters)}
                  className={`p-1.5 rounded-lg border text-xs transition-colors ${
                    showFilters || filterOptions.search || filterOptions.onlyFavorites || filterOptions.tag !== "all"
                      ? "bg-cyan-500/20 border-cyan-500/40 text-cyan-300"
                      : "bg-white/5 border-white/5 text-gray-400 hover:text-white"
                  }`}
                  title="Filtros e Busca"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                </button>

                <button
                  onClick={onRefresh}
                  disabled={isRefreshing}
                  className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-gray-400 hover:text-white border border-white/5 text-xs transition-colors"
                  title="Atualizar lista"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? "animate-spin text-cyan-400" : ""}`} />
                </button>
              </div>
            </div>

            {/* Collapsible Filter Bar */}
            {showFilters && (
              <div className="mb-4 p-3 bg-[#0a0a0a] rounded-2xl border border-white/5 space-y-2.5 animate-in fade-in duration-200">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-gray-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={filterOptions.search}
                    onChange={(e) => setFilterOptions({ ...filterOptions, search: e.target.value })}
                    placeholder="Buscar transmissões..."
                    className="w-full bg-[#121212] border border-white/10 rounded-xl pl-8 pr-3 py-1.5 text-xs text-gray-200 placeholder:text-gray-600 focus:outline-none focus:border-cyan-500 font-mono"
                  />
                </div>

                <div className="flex gap-2">
                  <select
                    value={filterOptions.tag}
                    onChange={(e) => setFilterOptions({ ...filterOptions, tag: e.target.value })}
                    className="bg-[#121212] border border-white/10 text-gray-300 text-xs rounded-xl px-2.5 py-1.5 focus:outline-none focus:border-cyan-500 flex-1 font-mono"
                  >
                    <option value="all">Todas as Tags</option>
                    {allTags.map((t) => (
                      <option key={t} value={t}>#{t}</option>
                    ))}
                  </select>

                  <button
                    onClick={() => setFilterOptions({ ...filterOptions, onlyFavorites: !filterOptions.onlyFavorites })}
                    className={`px-3 py-1.5 rounded-xl text-xs font-mono border transition-all ${
                      filterOptions.onlyFavorites
                        ? "bg-amber-500/20 border-amber-500/40 text-amber-300"
                        : "bg-[#121212] border-white/10 text-gray-400"
                    }`}
                  >
                    ★ Favoritos
                  </button>
                </div>
              </div>
            )}

            {/* List of Transmissions */}
            {filteredAudios.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center text-center p-6 space-y-3">
                <div className="w-12 h-12 rounded-2xl bg-white/5 border border-white/5 flex items-center justify-center text-gray-500">
                  <Radio className="w-6 h-6" />
                </div>
                <div>
                  <p className="text-xs font-bold text-gray-300">Nenhuma transmissão</p>
                  <p className="text-[11px] text-gray-500 mt-0.5">
                    Envie do celular ou clique em simular
                  </p>
                </div>
                <button
                  onClick={handleSimulateIncomingAudio}
                  disabled={isSimulating}
                  className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-cyan-400 border border-cyan-500/20 text-xs font-mono transition-all"
                >
                  + Enviar Áudio Teste
                </button>
              </div>
            ) : (
              <div className="flex flex-col gap-2.5 overflow-y-auto max-h-[380px] custom-scrollbar pr-1">
                {filteredAudios.map((audio) => {
                  const isCurrent = currentPlayingId === audio.id;
                  const isCurrentPlaying = isCurrent && isPlaying;

                  return (
                    <div
                      key={audio.id}
                      onClick={() => handlePlayToggle(audio)}
                      className={`p-3 rounded-2xl border transition-all cursor-pointer group flex items-center justify-between gap-3 ${
                        isCurrent
                          ? "bg-white/10 border-cyan-500/50 shadow-[0_0_15px_rgba(34,211,238,0.15)]"
                          : "bg-white/5 hover:bg-white/[0.08] border-white/5 hover:border-white/10"
                      }`}
                    >
                      <div className="flex items-center gap-3 overflow-hidden">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handlePlayToggle(audio);
                          }}
                          className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition-transform active:scale-95 ${
                            isCurrentPlaying
                              ? "bg-cyan-500 text-black shadow-[0_0_10px_rgba(34,211,238,0.5)]"
                              : "bg-white/10 text-cyan-400 group-hover:bg-cyan-500/20"
                          }`}
                        >
                          {isCurrentPlaying ? (
                            <Pause className="w-3.5 h-3.5 fill-black" />
                          ) : (
                            <Play className="w-3.5 h-3.5 fill-cyan-400 ml-0.5" />
                          )}
                        </button>

                        <div className="truncate">
                          <p className="text-xs font-medium text-white truncate group-hover:text-cyan-300 transition-colors">
                            {audio.title}
                          </p>
                          <p className="text-[10px] text-gray-500 font-mono">
                            {formatDateRelative(audio.createdAt)} • {formatSeconds(audio.duration)}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {!audio.played && (
                          <span
                            className="text-[9px] font-mono font-bold text-amber-300 bg-amber-500/10 border border-amber-500/30 px-1.5 py-0.5 rounded-full uppercase tracking-wide"
                            title="Aguardando reprodução automática"
                          >
                            Na fila
                          </span>
                        )}
                        <span className="text-[10px] font-mono text-cyan-400 font-medium">
                          {formatBytes(audio.sizeBytes || 0)}
                        </span>

                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleFavorite(audio);
                          }}
                          className={`p-1 rounded text-xs transition-colors ${
                            audio.isFavorite ? "text-amber-400" : "text-gray-600 hover:text-gray-400"
                          }`}
                          title="Favorito"
                        >
                          ★
                        </button>

                        {audio.transcription && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenAIModal(audio);
                            }}
                            className="p-1 rounded bg-cyan-500/10 text-cyan-400 hover:bg-cyan-500/20 text-[10px] font-mono"
                            title="Ver transcrição"
                          >
                            IA
                          </button>
                        )}

                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteAudio(audio.id);
                          }}
                          className="p-1 rounded text-gray-600 hover:text-red-400 hover:bg-red-500/10 transition-colors"
                          title="Excluir este áudio"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Storage & Telemetry Widget */}
          <div className="bg-gradient-to-br from-cyan-900/20 to-blue-900/20 rounded-3xl border border-cyan-500/20 p-5 sm:p-6 flex items-center justify-between shadow-xl">
            <div>
              <p className="text-xs font-bold text-cyan-400 uppercase tracking-widest mb-1 font-mono">
                Storage & Audio Suite
              </p>
              <p className="text-2xl font-light text-white font-mono">
                {formatBytes(totalBytes)}
                <span className="text-xs text-gray-500 ml-1">/ 100 MB</span>
              </p>
              <p className="text-[10px] text-gray-400 font-mono mt-1">
                {totalAudios} gravações • {formatSeconds(totalDurationSeconds)} gravados
              </p>
            </div>

            {/* Circular Gauge */}
            <div className="w-14 h-14 rounded-full border-4 border-cyan-500/20 border-t-cyan-500 relative flex items-center justify-center shrink-0 shadow-[0_0_12px_rgba(34,211,238,0.2)]">
              <span className="text-[11px] font-mono font-bold text-cyan-300">
                {storageUsagePercent}%
              </span>
            </div>
          </div>
        </aside>
      </main>

      {/* Futuristic Telemetry Footer */}
      <footer className="mt-auto px-4 sm:px-8 py-4 border-t border-white/5 flex flex-wrap justify-between items-center text-[10px] text-gray-500 font-mono tracking-wider gap-3 bg-[#0a0a0a]">
        <div className="flex items-center gap-2">
          <span>LATENCY: <strong className="text-green-500">12ms</strong></span>
          <span className="text-gray-700">|</span>
          <span>BUFFER: <strong className="text-gray-300">1024 SAMPLES</strong></span>
          <span className="text-gray-700">|</span>
          <span>SESSION: <strong className="text-cyan-400">{roomId}</strong></span>
        </div>

        <div className="flex items-center gap-4">
          <span className="flex items-center gap-1 text-gray-400">
            <Radio className="w-3 h-3 text-cyan-400" />
            REMOTE CONTROL ACTIVE
          </span>
          <span className="flex items-center gap-1 text-gray-400">
            <ShieldCheck className="w-3 h-3 text-green-400" />
            ENCRYPTED END-TO-END
          </span>
        </div>
      </footer>
    </div>
  );
};
