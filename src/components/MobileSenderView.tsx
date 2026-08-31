import React, { useState, useRef, useEffect } from "react";
import {
  Mic,
  Square,
  Pause,
  Play,
  Upload,
  Send,
  RotateCcw,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  Smartphone,
  Radio,
  FileAudio,
  Monitor,
  Volume2,
  Tag as TagIcon,
  Activity,
  ShieldCheck,
} from "lucide-react";
import { AudioVisualizer } from "./AudioVisualizer";
import {
  formatSeconds,
  formatMilliseconds,
  formatBytes,
  getDeviceName,
  playRecordBeep,
  generateTestVoiceAudioBlob,
} from "../utils/audioHelpers";

interface MobileSenderViewProps {
  roomId: string;
  onSwitchToReceiver: () => void;
  authToken?: string | null;
}

export const MobileSenderView: React.FC<MobileSenderViewProps> = ({
  roomId,
  onSwitchToReceiver,
  authToken,
}) => {
  const [activeTab, setActiveTab] = useState<"record" | "file">("record");
  
  // Recording states
  const [isRecording, setIsRecording] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [recordingTime, setRecordingTime] = useState(0);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [audioDuration, setAudioDuration] = useState<number>(0);
  const [audioMimeType, setAudioMimeType] = useState<string>("audio/webm");

  // File upload states
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileDuration, setFileDuration] = useState<number>(0);

  // Metadata
  const [title, setTitle] = useState("");
  const [senderName, setSenderName] = useState(() => getDeviceName());
  const [notes, setNotes] = useState("");
  const [selectedTags, setSelectedTags] = useState<string[]>([]);

  // Sending status
  const [isUploading, setIsUploading] = useState(false);
  const [uploadSuccess, setUploadSuccess] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [sentCount, setSentCount] = useState(0);

  // Refs
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const timerIntervalRef = useRef<any>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const availableTags = ["Urgente", "Ideia", "Reunião", "Lembrete", "Nota de Voz", "Transmissão"];

  // Clean up streams & audio URLs on unmount
  useEffect(() => {
    return () => {
      stopTracks();
      if (timerIntervalRef.current) clearInterval(timerIntervalRef.current);
      if (audioUrl) URL.revokeObjectURL(audioUrl);
    };
  }, [audioUrl]);

  const stopTracks = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
  };

  // Start Mic Recording
  const startRecording = async () => {
    try {
      setUploadError(null);
      setUploadSuccess(false);
      if (audioUrl) URL.revokeObjectURL(audioUrl);
      setAudioBlob(null);
      setAudioUrl(null);
      audioChunksRef.current = [];

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      streamRef.current = stream;

      // Determine best audio mime type supported
      let mime = "audio/webm";
      if (MediaRecorder.isTypeSupported("audio/webm;codecs=opus")) {
        mime = "audio/webm;codecs=opus";
      } else if (MediaRecorder.isTypeSupported("audio/mp4")) {
        mime = "audio/mp4";
      } else if (MediaRecorder.isTypeSupported("audio/ogg;codecs=opus")) {
        mime = "audio/ogg;codecs=opus";
      }
      setAudioMimeType(mime);

      const recorder = new MediaRecorder(stream, { mimeType: mime });
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          audioChunksRef.current.push(e.data);
        }
      };

      recorder.onstop = () => {
        const finalBlob = new Blob(audioChunksRef.current, { type: mime });
        setAudioBlob(finalBlob);
        const url = URL.createObjectURL(finalBlob);
        setAudioUrl(url);
        stopTracks();
      };

      recorder.start(200); // 200ms slices
      setIsRecording(true);
      setIsPaused(false);
      setRecordingTime(0);
      playRecordBeep(true);

      const startTime = Date.now();
      timerIntervalRef.current = setInterval(() => {
        const elapsed = (Date.now() - startTime) / 1000;
        setRecordingTime(elapsed);
        setAudioDuration(elapsed);
      }, 50);
    } catch (err: any) {
      console.error("Erro ao acessar microfone:", err);
      setUploadError("Não foi possível acessar o microfone. Verifique as permissões no seu navegador.");
    }
  };

  // Pause / Resume
  const togglePause = () => {
    if (!mediaRecorderRef.current || !isRecording) return;
    if (isPaused) {
      mediaRecorderRef.current.resume();
      setIsPaused(false);
    } else {
      mediaRecorderRef.current.pause();
      setIsPaused(true);
    }
  };

  // Stop Recording
  const stopRecording = () => {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      setIsPaused(false);
      if (timerIntervalRef.current) clearInterval(timerIntervalRef.current);
      playRecordBeep(false);
    }
  };

  // Discard & Reset Recording
  const resetRecording = () => {
    stopTracks();
    if (timerIntervalRef.current) clearInterval(timerIntervalRef.current);
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    setIsRecording(false);
    setIsPaused(false);
    setRecordingTime(0);
    setAudioBlob(null);
    setAudioUrl(null);
    setAudioDuration(0);
  };

  // File Upload Handling
  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setSelectedFile(file);
    setAudioMimeType(file.type || "audio/mp3");
    setUploadError(null);
    setUploadSuccess(false);

    // Read audio duration using Audio element
    const tempUrl = URL.createObjectURL(file);
    const audio = new Audio(tempUrl);
    audio.onloadedmetadata = () => {
      setFileDuration(audio.duration || 0);
      URL.revokeObjectURL(tempUrl);
    };

    if (!title) {
      const cleanName = file.name.replace(/\.[^/.]+$/, "").replace(/[-_]/g, " ");
      setTitle(cleanName);
    }
  };

  const handleTagToggle = (tag: string) => {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };

  const blobToBase64 = (blob: Blob): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const res = reader.result as string;
        resolve(res);
      };
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  };

  // Send to Desktop Receiver
  const handleSendAudio = async () => {
    const targetBlob = activeTab === "record" ? audioBlob : selectedFile;
    const duration = activeTab === "record" ? audioDuration : fileDuration;

    if (!targetBlob) {
      setUploadError("Grave um áudio ou selecione um arquivo primeiro.");
      return;
    }

    try {
      setIsUploading(true);
      setUploadError(null);

      const base64Audio = await blobToBase64(targetBlob);

      const payload = {
        roomId,
        title: title.trim() || `Áudio Celular (${new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })})`,
        senderName: senderName.trim() || getDeviceName(),
        senderDevice: `${getDeviceName()} • Mobile`,
        duration,
        mimeType: audioMimeType || targetBlob.type || "audio/webm",
        audioBase64: base64Audio,
        notes: notes.trim(),
        tags: selectedTags,
      };

      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (authToken) {
        headers["Authorization"] = `Bearer ${authToken}`;
      }

      const response = await fetch("/api/audios", {
        method: "POST",
        headers,
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        throw new Error("Falha na resposta do servidor ao enviar áudio.");
      }

      if (typeof navigator !== "undefined" && navigator.vibrate) {
        navigator.vibrate([50, 80, 50]);
      }

      setUploadSuccess(true);
      setSentCount((c) => c + 1);

      // Reset form
      resetRecording();
      setSelectedFile(null);
      setTitle("");
      setNotes("");
      setSelectedTags([]);

      setTimeout(() => {
        setUploadSuccess(false);
      }, 5000);
    } catch (err: any) {
      console.error("Erro ao enviar:", err);
      setUploadError("Erro ao enviar áudio. Verifique sua conexão e tente novamente.");
    } finally {
      setIsUploading(false);
    }
  };

  // Quick Synthetic Test
  const handleSendSyntheticTest = async () => {
    try {
      setIsUploading(true);
      setUploadError(null);
      const test = await generateTestVoiceAudioBlob();
      const base64 = await blobToBase64(test.blob);

      const payload = {
        roomId,
        title: `Teste Rápido Mobile #${Math.floor(100 + Math.random() * 900)}`,
        senderName: senderName || getDeviceName(),
        senderDevice: `${getDeviceName()} • Teste Rápido`,
        duration: test.duration,
        mimeType: "audio/wav",
        audioBase64: base64,
        notes: "Áudio de voz sintetizado automaticamente para teste instantâneo.",
        tags: ["Teste", "Voz"],
      };

      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (authToken) {
        headers["Authorization"] = `Bearer ${authToken}`;
      }

      await fetch("/api/audios", {
        method: "POST",
        headers,
        body: JSON.stringify(payload),
      });

      setUploadSuccess(true);
      setSentCount((c) => c + 1);
      setTimeout(() => setUploadSuccess(false), 4000);
    } catch (e: any) {
      setUploadError("Falha ao gerar áudio de teste.");
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#050505] text-[#e0e0e0] flex flex-col max-w-md mx-auto shadow-2xl border-x border-white/5 selection:bg-cyan-500/30 selection:text-cyan-200">
      {/* Top Mobile Bar */}
      <header className="p-4 border-b border-white/5 bg-[#0a0a0a]/90 backdrop-blur-md sticky top-0 z-30 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 bg-gradient-to-br from-cyan-500 to-blue-600 rounded-xl shadow-[0_0_12px_rgba(34,211,238,0.35)] flex items-center justify-center shrink-0">
            <Smartphone className="w-4 h-4 text-black" />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-green-500 animate-pulse shadow-[0_0_6px_rgba(34,197,94,0.6)]"></span>
              <span className="text-xs font-bold text-white tracking-wider font-mono uppercase">
                EMISSOR MOBILE
              </span>
            </div>
            <p className="text-[10px] text-gray-500 font-mono">
              Sessão: <strong className="text-cyan-400">{roomId}</strong>
            </p>
          </div>
        </div>

        <button
          onClick={onSwitchToReceiver}
          className="px-3 py-1.5 rounded-full bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white text-xs font-medium font-mono border border-white/10 flex items-center gap-1.5 transition-all"
          title="Ver Painel do Computador"
        >
          <Monitor className="w-3.5 h-3.5 text-cyan-400" />
          <span>Painel</span>
        </button>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 p-4 space-y-4 overflow-y-auto custom-scrollbar">
        {/* Connection Status Banner */}
        <div className="bg-gradient-to-r from-cyan-950/40 via-[#0e0e0e] to-blue-950/40 border border-cyan-500/20 rounded-2xl p-3.5 flex items-center justify-between shadow-lg">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-cyan-500/20 text-cyan-400 flex items-center justify-center">
              <Radio className="w-4 h-4 animate-pulse" />
            </div>
            <div>
              <p className="text-xs font-bold text-white font-mono uppercase">Canal Sincronizado</p>
              <p className="text-[10px] text-gray-400 font-mono">Pronto para transmissão instantânea</p>
            </div>
          </div>
          {sentCount > 0 && (
            <span className="text-[10px] font-mono font-bold bg-cyan-500/20 text-cyan-300 border border-cyan-500/30 px-2 py-0.5 rounded-full shadow-[0_0_8px_rgba(34,211,238,0.2)]">
              {sentCount} ENVIADO{sentCount > 1 ? "S" : ""}
            </span>
          )}
        </div>

        {/* Tab Switcher: Record vs File Upload */}
        <div className="grid grid-cols-2 p-1 bg-[#121212] rounded-xl border border-white/5">
          <button
            onClick={() => {
              setActiveTab("record");
              setSelectedFile(null);
            }}
            className={`py-2 text-xs font-bold font-mono uppercase tracking-wider rounded-lg flex items-center justify-center gap-2 transition-all ${
              activeTab === "record"
                ? "bg-cyan-500 text-black shadow-[0_0_12px_rgba(34,211,238,0.3)]"
                : "text-gray-400 hover:text-white"
            }`}
          >
            <Mic className="w-3.5 h-3.5" />
            <span>Gravar Microfone</span>
          </button>

          <button
            onClick={() => {
              setActiveTab("file");
              resetRecording();
            }}
            className={`py-2 text-xs font-bold font-mono uppercase tracking-wider rounded-lg flex items-center justify-center gap-2 transition-all ${
              activeTab === "file"
                ? "bg-cyan-500 text-black shadow-[0_0_12px_rgba(34,211,238,0.3)]"
                : "text-gray-400 hover:text-white"
            }`}
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Enviar Arquivo</span>
          </button>
        </div>

        {/* Success Alert */}
        {uploadSuccess && (
          <div className="bg-emerald-950/30 border border-emerald-500/40 rounded-2xl p-4 text-emerald-300 flex items-center gap-3 shadow-[0_0_15px_rgba(34,197,94,0.15)] animate-in fade-in duration-300">
            <CheckCircle2 className="w-6 h-6 text-emerald-400 shrink-0" />
            <div>
              <p className="text-xs font-bold text-white font-mono uppercase">Áudio entregue no computador!</p>
              <p className="text-[11px] text-emerald-300/80">
                O receptor recebeu e já pode reproduzir e transcrever com IA.
              </p>
            </div>
          </div>
        )}

        {/* Error Alert */}
        {uploadError && (
          <div className="bg-rose-950/30 border border-rose-500/40 rounded-2xl p-3.5 text-rose-300 flex items-center gap-2.5 text-xs shadow-[0_0_15px_rgba(244,63,94,0.15)]">
            <AlertCircle className="w-5 h-5 text-rose-400 shrink-0" />
            <span>{uploadError}</span>
          </div>
        )}

        {/* Tab 1: Direct Mic Recording Studio */}
        {activeTab === "record" && (
          <div className="bg-[#0a0a0a] border border-white/5 rounded-3xl p-6 flex flex-col items-center text-center shadow-xl relative overflow-hidden">
            {/* Ambient Red Glow when recording */}
            {isRecording && (
              <div className="absolute inset-0 bg-red-500/10 animate-pulse pointer-events-none" />
            )}

            {/* Timer Display */}
            <div className="mb-2 z-10">
              <span className="font-mono text-4xl sm:text-5xl font-light tracking-tight text-white">
                {isRecording ? formatMilliseconds(recordingTime) : formatSeconds(audioDuration || 0)}
              </span>
              <p className="text-[10px] text-gray-500 uppercase tracking-widest font-mono mt-1">
                {isRecording ? (isPaused ? "GRAVAÇÃO EM PAUSA" : "GRAVANDO EM TEMPO REAL...") : (audioBlob ? "ÁUDIO CAPTURADO COM SUCESSO" : "PRONTO PARA INICIAR")}
              </p>
            </div>

            {/* Sound wave visualizer */}
            <div className="w-full my-3 z-10">
              <AudioVisualizer
                stream={streamRef.current}
                isRecording={isRecording}
                isPaused={isPaused}
                height={65}
              />
            </div>

            {/* Controls Bar */}
            <div className="flex items-center justify-center gap-5 my-3 z-10">
              {/* Reset/Discard Button */}
              {(isRecording || audioBlob) && (
                <button
                  onClick={resetRecording}
                  className="w-11 h-11 rounded-full bg-white/5 hover:bg-white/10 text-gray-400 hover:text-white flex items-center justify-center transition-all border border-white/10"
                  title="Descartar gravação"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
              )}

              {/* Main Record / Stop Action Button */}
              {!isRecording && !audioBlob ? (
                <button
                  onClick={startRecording}
                  className="w-20 h-20 rounded-full bg-gradient-to-tr from-rose-600 to-red-500 hover:from-rose-500 hover:to-red-400 text-white flex flex-col items-center justify-center shadow-[0_0_25px_rgba(239,68,68,0.5)] active:scale-95 transition-all"
                >
                  <Mic className="w-7 h-7" />
                  <span className="text-[9px] font-bold font-mono uppercase tracking-wider mt-1">GRAVAR</span>
                </button>
              ) : isRecording ? (
                <button
                  onClick={stopRecording}
                  className="w-20 h-20 rounded-full bg-[#121212] border-2 border-red-500 hover:bg-red-950/30 text-red-400 flex flex-col items-center justify-center shadow-[0_0_25px_rgba(239,68,68,0.4)] active:scale-95 transition-all animate-pulse"
                >
                  <Square className="w-6 h-6 fill-red-500 text-red-500" />
                  <span className="text-[9px] font-bold font-mono uppercase tracking-wider mt-1">PARAR</span>
                </button>
              ) : (
                /* Ready State with Recorded Audio */
                <button
                  onClick={startRecording}
                  className="w-14 h-14 rounded-full bg-white/5 hover:bg-white/10 text-red-400 flex items-center justify-center border border-white/10 transition-all"
                  title="Gravar novamente"
                >
                  <Mic className="w-5 h-5 text-red-400" />
                </button>
              )}

              {/* Pause / Resume Button */}
              {isRecording && (
                <button
                  onClick={togglePause}
                  className="w-11 h-11 rounded-full bg-white/5 hover:bg-white/10 text-gray-300 flex items-center justify-center transition-all border border-white/10"
                  title={isPaused ? "Continuar" : "Pausar"}
                >
                  {isPaused ? <Play className="w-4 h-4 text-cyan-400" /> : <Pause className="w-4 h-4 text-amber-400" />}
                </button>
              )}
            </div>

            {/* Audio Preview Player */}
            {audioUrl && !isRecording && (
              <div className="w-full mt-2 pt-3 border-t border-white/5 z-10">
                <p className="text-[10px] font-mono uppercase tracking-wider text-gray-400 mb-2 flex items-center justify-center gap-1.5">
                  <Volume2 className="w-3 h-3 text-cyan-400" />
                  Prévia da Captura
                </p>
                <audio controls src={audioUrl} className="w-full h-9 rounded-lg" />
              </div>
            )}
          </div>
        )}

        {/* Tab 2: Audio File Upload */}
        {activeTab === "file" && (
          <div className="bg-[#0a0a0a] border border-white/5 rounded-3xl p-6 space-y-4 text-center shadow-xl">
            <input
              type="file"
              ref={fileInputRef}
              accept="audio/*,.mp3,.wav,.m4a,.ogg,.aac,.webm,.opus"
              onChange={handleFileSelect}
              className="hidden"
            />

            {!selectedFile ? (
              <div
                onClick={() => fileInputRef.current?.click()}
                className="border-2 border-dashed border-white/10 hover:border-cyan-500/50 rounded-2xl p-8 cursor-pointer transition-all bg-[#121212]/40 hover:bg-cyan-500/5 group flex flex-col items-center"
              >
                <div className="w-14 h-14 rounded-2xl bg-cyan-500/10 text-cyan-400 group-hover:scale-110 transition-transform flex items-center justify-center mb-3 border border-cyan-500/20 shadow-[0_0_15px_rgba(34,211,238,0.2)]">
                  <FileAudio className="w-7 h-7" />
                </div>
                <p className="text-sm font-bold text-white mb-1 font-mono">Selecionar Arquivo de Áudio</p>
                <p className="text-xs text-gray-500 font-mono">
                  MP3, WAV, M4A, OGG, WhatsApp Audio
                </p>
              </div>
            ) : (
              <div className="bg-[#121212] border border-white/10 rounded-2xl p-4 text-left space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3 overflow-hidden">
                    <div className="w-10 h-10 rounded-xl bg-cyan-500/20 text-cyan-400 flex items-center justify-center shrink-0">
                      <FileAudio className="w-5 h-5" />
                    </div>
                    <div className="truncate">
                      <p className="text-xs font-bold text-white truncate">{selectedFile.name}</p>
                      <p className="text-[10px] text-gray-400 font-mono">
                        {formatBytes(selectedFile.size)} {fileDuration > 0 && `• ${formatSeconds(fileDuration)}`}
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={() => setSelectedFile(null)}
                    className="text-xs text-red-400 hover:text-red-300 p-1.5 hover:bg-white/5 rounded-lg font-mono"
                  >
                    Trocar
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Optional Metadata Section */}
        <div className="bg-[#121212] border border-white/5 rounded-2xl p-4 space-y-3 shadow-xl">
          <div>
            <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider font-mono block mb-1">
              Título / Assunto (opcional)
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ex: Mensagem de voz, Resumo da reunião"
              className="w-full bg-[#0a0a0a] border border-white/10 rounded-xl px-3 py-2 text-xs text-gray-200 placeholder:text-gray-600 focus:outline-none focus:border-cyan-500 font-mono"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider font-mono block mb-1">
                Remetente
              </label>
              <input
                type="text"
                value={senderName}
                onChange={(e) => setSenderName(e.target.value)}
                placeholder="Ex: Celular Jardel"
                className="w-full bg-[#0a0a0a] border border-white/10 rounded-xl px-3 py-2 text-xs text-gray-200 placeholder:text-gray-600 focus:outline-none focus:border-cyan-500 font-mono"
              />
            </div>
            <div>
              <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider font-mono block mb-1">
                Nota Rápida
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Ex: Ouvir urgente"
                className="w-full bg-[#0a0a0a] border border-white/10 rounded-xl px-3 py-2 text-xs text-gray-200 placeholder:text-gray-600 focus:outline-none focus:border-cyan-500 font-mono"
              />
            </div>
          </div>

          {/* Quick Tag Pills */}
          <div>
            <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider font-mono block mb-1.5 flex items-center gap-1">
              <TagIcon className="w-3 h-3 text-cyan-400" />
              Etiquetas
            </label>
            <div className="flex flex-wrap gap-1.5">
              {availableTags.map((tag) => {
                const active = selectedTags.includes(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => handleTagToggle(tag)}
                    className={`px-2.5 py-1 rounded-lg text-[10px] font-mono font-medium transition-all ${
                      active
                        ? "bg-cyan-500 text-black font-bold shadow-[0_0_8px_rgba(34,211,238,0.3)]"
                        : "bg-[#0a0a0a] border border-white/10 text-gray-400 hover:text-white"
                    }`}
                  >
                    #{tag}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Primary Send Button */}
        <div className="pt-1">
          <button
            onClick={handleSendAudio}
            disabled={isUploading || (!audioBlob && !selectedFile)}
            className="w-full py-3.5 px-4 rounded-2xl bg-cyan-500 hover:bg-cyan-400 disabled:opacity-30 disabled:cursor-not-allowed text-black font-bold uppercase tracking-widest text-xs shadow-[0_0_20px_rgba(34,211,238,0.4)] active:scale-[0.98] transition-all flex items-center justify-center gap-2"
          >
            {isUploading ? (
              <>
                <div className="w-4 h-4 border-2 border-black/30 border-t-black rounded-full animate-spin" />
                <span>Transmitindo ao Receptor...</span>
              </>
            ) : (
              <>
                <Send className="w-4 h-4" />
                <span>Transmitir ao Computador</span>
              </>
            )}
          </button>
        </div>

        {/* Instant Demo Simulation Button */}
        <div className="pt-2 border-t border-white/5 text-center">
          <button
            onClick={handleSendSyntheticTest}
            disabled={isUploading}
            className="text-[10px] text-gray-500 hover:text-cyan-400 font-mono transition-colors inline-flex items-center gap-1.5 py-1"
          >
            <Sparkles className="w-3 h-3 text-cyan-400" />
            <span>Enviar áudio de teste sintético (1 clique)</span>
          </button>
        </div>
      </main>
    </div>
  );
};
