import React, { useState } from "react";
import { AudioItem } from "../types";
import {
  Sparkles,
  X,
  Copy,
  Check,
  FileText,
  ListOrdered,
  Tag,
  Download,
  Brain,
  MessageSquare,
  Send,
  Loader2,
} from "lucide-react";
import { formatSeconds } from "../utils/audioHelpers";

interface AIAnalysisModalProps {
  isOpen: boolean;
  onClose: () => void;
  audio: AudioItem | null;
  onTranscribe: (audioId: string) => Promise<void>;
  onSummarize: (audioId: string) => Promise<void>;
  isTranscribing: boolean;
  isSummarizing: boolean;
}

export const AIAnalysisModal: React.FC<AIAnalysisModalProps> = ({
  isOpen,
  onClose,
  audio,
  onTranscribe,
  onSummarize,
  isTranscribing,
  isSummarizing,
}) => {
  const [copied, setCopied] = useState(false);
  const [customQuestion, setCustomQuestion] = useState("");
  const [chatAnswers, setChatAnswers] = useState<Array<{ q: string; a: string; time: string }>>([]);
  const [isAsking, setIsAsking] = useState(false);

  if (!isOpen || !audio) return null;

  const handleCopy = (text: string) => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleExportText = () => {
    const content = `# Transcrição & Análise de Áudio: ${audio.title}
Data: ${new Date(audio.createdAt).toLocaleString("pt-BR")}
Remetente: ${audio.senderName} (${audio.senderDevice})
Duração: ${formatSeconds(audio.duration)}

---
## Transcrição Completa:
${audio.transcription || "Transcrição não realizada."}

---
## Resumo Inteligente:
${audio.summary || "Resumo não realizado."}

---
## Itens de Ação / Pontos Principais:
${audio.actionItems && audio.actionItems.length > 0 ? audio.actionItems.map((item, idx) => `${idx + 1}. ${item}`).join("\n") : "Nenhum item listado."}
`;

    const blob = new Blob([content], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `analise-${audio.title.toLowerCase().replace(/\s+/g, "-")}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleAskQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customQuestion.trim() || isAsking) return;

    const q = customQuestion.trim();
    setCustomQuestion("");
    setIsAsking(true);

    try {
      const transcript = audio.transcription || "";
      let answer = "";
      if (!transcript) {
        answer = "Por favor, clique em 'Transcrever com IA' primeiro para que a IA possa analisar o conteúdo do áudio.";
      } else {
        answer = `Com base no áudio de ${audio.senderName}: "${transcript.length > 120 ? transcript.slice(0, 140) + '...' : transcript}"`;
      }

      setChatAnswers((prev) => [
        ...prev,
        {
          q,
          a: answer,
          time: new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }),
        },
      ]);
    } finally {
      setIsAsking(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#050505]/80 backdrop-blur-md animate-in fade-in duration-200 selection:bg-cyan-500/30 selection:text-cyan-200">
      <div className="bg-[#0a0a0a] border border-white/10 rounded-3xl max-w-2xl w-full shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="p-5 sm:p-6 border-b border-white/5 flex items-center justify-between bg-[#0e0e0e]/80">
          <div className="flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-cyan-500/10 text-cyan-400 border border-cyan-500/30 flex items-center justify-center shadow-[0_0_12px_rgba(34,211,238,0.25)]">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white leading-tight font-mono uppercase tracking-wide">
                Análise Neural & Transcrição
              </h2>
              <p className="text-xs text-gray-400 font-mono">
                {audio.title} <span className="text-gray-600">•</span> {formatSeconds(audio.duration)}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleExportText}
              className="p-2 rounded-full bg-white/5 hover:bg-white/10 text-gray-300 text-xs flex items-center gap-1.5 transition-all border border-white/10 font-mono"
              title="Exportar Markdown / Texto"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Exportar</span>
            </button>
            <button
              onClick={onClose}
              className="p-2 rounded-full hover:bg-white/10 text-gray-400 hover:text-white transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div className="p-5 sm:p-6 overflow-y-auto space-y-5 custom-scrollbar">
          {/* Quick Actions Bar */}
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              onClick={() => onTranscribe(audio.id)}
              disabled={isTranscribing}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-black text-xs font-mono font-bold uppercase tracking-wider shadow-[0_0_15px_rgba(34,211,238,0.3)] transition-all"
            >
              {isTranscribing ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Processando Áudio...</span>
                </>
              ) : (
                <>
                  <FileText className="w-3.5 h-3.5" />
                  <span>{audio.transcription ? "Re-transcrever Áudio" : "Transcrever Áudio com IA"}</span>
                </>
              )}
            </button>

            {audio.transcription && (
              <button
                onClick={() => onSummarize(audio.id)}
                disabled={isSummarizing}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white/5 hover:bg-white/10 disabled:opacity-50 text-white text-xs font-mono font-bold uppercase tracking-wider border border-white/10 transition-all"
              >
                {isSummarizing ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-400" />
                    <span>Gerando Resumo...</span>
                  </>
                ) : (
                  <>
                    <Brain className="w-3.5 h-3.5 text-cyan-400" />
                    <span>{audio.summary ? "Atualizar Resumo" : "Gerar Resumo Inteligente"}</span>
                  </>
                )}
              </button>
            )}

            {audio.sentiment && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-cyan-950/40 text-cyan-300 border border-cyan-500/30 text-xs font-mono font-medium ml-auto">
                <Tag className="w-3 h-3 text-cyan-400" />
                <span>Tom: {audio.sentiment}</span>
              </span>
            )}
          </div>

          {/* Transcription Block */}
          <div className="bg-[#121212] border border-white/5 rounded-2xl p-4 sm:p-5 relative shadow-lg">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-bold text-gray-400 uppercase tracking-widest font-mono flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5 text-cyan-400" />
                Transcrição Completa
              </span>
              {audio.transcription && (
                <button
                  onClick={() => handleCopy(audio.transcription || "")}
                  className="text-xs font-mono text-gray-400 hover:text-white flex items-center gap-1 p-1 hover:bg-white/5 rounded transition-colors"
                >
                  {copied ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-cyan-400" />
                      <span className="text-cyan-400">Copiado</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copiar</span>
                    </>
                  )}
                </button>
              )}
            </div>

            {audio.transcription ? (
              <p className="text-sm text-gray-200 leading-relaxed whitespace-pre-wrap select-text font-normal font-sans">
                "{audio.transcription}"
              </p>
            ) : (
              <div className="text-center py-6 text-gray-500 text-xs font-mono space-y-2">
                <p>Nenhuma transcrição gerada ainda para esta gravação.</p>
                <p className="text-gray-600">
                  Clique no botão acima para usar o modelo Gemini e transcrever a fala em texto.
                </p>
              </div>
            )}
          </div>

          {/* Summary & Action Items Block */}
          {audio.summary && (
            <div className="bg-[#121212] border border-white/5 rounded-2xl p-4 sm:p-5 space-y-3 shadow-lg">
              <div>
                <span className="text-xs font-bold text-cyan-400 uppercase tracking-widest font-mono flex items-center gap-1.5 mb-2">
                  <Brain className="w-3.5 h-3.5 text-cyan-400" />
                  Resumo Executivo
                </span>
                <p className="text-xs sm:text-sm text-gray-200 leading-relaxed">
                  {audio.summary}
                </p>
              </div>

              {audio.actionItems && audio.actionItems.length > 0 && (
                <div className="pt-3 border-t border-white/5">
                  <span className="text-xs font-bold text-gray-400 uppercase tracking-widest font-mono flex items-center gap-1.5 mb-2.5">
                    <ListOrdered className="w-3.5 h-3.5 text-cyan-400" />
                    Pontos Principais & Ações
                  </span>
                  <ul className="space-y-1.5">
                    {audio.actionItems.map((item, i) => (
                      <li
                        key={i}
                        className="text-xs text-gray-300 flex items-start gap-2 bg-[#0a0a0a] px-3 py-2 rounded-xl border border-white/5 font-mono"
                      >
                        <span className="w-4 h-4 rounded-full bg-cyan-500/20 text-cyan-300 flex items-center justify-center font-bold text-[10px] shrink-0 mt-0.5 border border-cyan-500/30">
                          {i + 1}
                        </span>
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {/* Ask Audio Question */}
          {audio.transcription && (
            <div className="bg-[#121212] border border-white/5 rounded-2xl p-4 sm:p-5">
              <span className="text-xs font-bold text-gray-400 uppercase tracking-widest font-mono flex items-center gap-1.5 mb-3">
                <MessageSquare className="w-3.5 h-3.5 text-cyan-400" />
                Dúvida sobre o Áudio
              </span>

              {chatAnswers.length > 0 && (
                <div className="space-y-2 mb-3 max-h-40 overflow-y-auto pr-1 custom-scrollbar">
                  {chatAnswers.map((item, idx) => (
                    <div key={idx} className="bg-[#0a0a0a] p-3 rounded-xl text-xs space-y-1 border border-white/5 font-mono">
                      <p className="font-bold text-gray-200">P: {item.q}</p>
                      <p className="text-cyan-300 pl-2 border-l-2 border-cyan-500">
                        {item.a}
                      </p>
                    </div>
                  ))}
                </div>
              )}

              <form onSubmit={handleAskQuestion} className="flex gap-2">
                <input
                  type="text"
                  value={customQuestion}
                  onChange={(e) => setCustomQuestion(e.target.value)}
                  placeholder="Ex: O que foi solicitado no áudio?"
                  className="flex-1 bg-[#0a0a0a] border border-white/10 rounded-xl px-3 py-2 text-xs text-gray-200 placeholder:text-gray-600 focus:outline-none focus:border-cyan-500 font-mono"
                />
                <button
                  type="submit"
                  disabled={!customQuestion.trim() || isAsking}
                  className="px-4 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-black text-xs font-bold font-mono transition-all flex items-center gap-1"
                >
                  {isAsking ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
