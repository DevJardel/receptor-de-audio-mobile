import React, { useEffect, useState } from "react";
import QRCode from "qrcode";
import {
  QrCode,
  Copy,
  Check,
  Smartphone,
  ExternalLink,
  X,
  Wifi,
} from "lucide-react";

interface QRCodeModalProps {
  isOpen: boolean;
  onClose: () => void;
  roomId: string;
}

export const QRCodeModal: React.FC<QRCodeModalProps> = ({
  isOpen,
  onClose,
  roomId,
}) => {
  const [copied, setCopied] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string>("");

  // Construct mobile sender URL
  const mobileUrl = typeof window !== "undefined"
    ? `${window.location.origin}${window.location.pathname}?mode=sender&room=${encodeURIComponent(roomId)}`
    : `https://app.com/?mode=sender&room=${roomId}`;

  useEffect(() => {
    if (!isOpen) return;

    QRCode.toDataURL(
      mobileUrl,
      {
        width: 320,
        margin: 2,
        color: {
          dark: "#050505",
          light: "#ffffff",
        },
        errorCorrectionLevel: "H",
      },
      (err, url) => {
        if (!err && url) {
          setQrDataUrl(url);
        }
      }
    );
  }, [isOpen, mobileUrl]);

  const handleCopyLink = () => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(mobileUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#050505]/80 backdrop-blur-md animate-in fade-in duration-200">
      <div className="bg-[#0a0a0a] border border-white/10 rounded-3xl max-w-md w-full shadow-2xl overflow-hidden p-6 sm:p-8 relative selection:bg-cyan-500/30 selection:text-cyan-200">
        {/* Ambient Cyan Radial Glow */}
        <div
          className="absolute -top-24 -right-24 w-48 h-48 rounded-full pointer-events-none opacity-30 blur-2xl"
          style={{
            background: "radial-gradient(circle, #22d3ee 0%, transparent 70%)",
          }}
        />

        {/* Close Button */}
        <button
          onClick={onClose}
          className="absolute top-5 right-5 text-gray-400 hover:text-white p-2 rounded-full hover:bg-white/10 transition-colors z-10"
          title="Fechar"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Header */}
        <div className="text-center mb-6 z-10 relative">
          <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-cyan-500/10 text-cyan-400 border border-cyan-500/30 mb-3 shadow-[0_0_15px_rgba(34,211,238,0.25)]">
            <Smartphone className="w-6 h-6" />
          </div>
          <h2 className="text-xl font-bold text-white tracking-tight font-mono uppercase">
            Parear Smartphone
          </h2>
          <p className="text-xs text-gray-400 mt-1 font-mono">
            Aponte a câmera do celular para transmitir áudios ao vivo
          </p>
        </div>

        {/* QR Code Card */}
        <div className="bg-white p-4 rounded-2xl shadow-2xl flex flex-col items-center justify-center mx-auto max-w-[250px] border border-white/20">
          {qrDataUrl ? (
            <img
              src={qrDataUrl}
              alt="QR Code para conectar celular"
              className="w-52 h-52 object-contain rounded-xl"
            />
          ) : (
            <div className="w-52 h-52 flex items-center justify-center text-gray-700 text-xs font-mono">
              Gerando QR Code...
            </div>
          )}
          <div className="flex items-center gap-1.5 text-[11px] font-mono font-bold text-black mt-2">
            <Wifi className="w-3.5 h-3.5 text-green-600 animate-pulse" />
            <span>SESSÃO: <strong className="text-cyan-700">{roomId}</strong></span>
          </div>
        </div>

        {/* Step Guide */}
        <div className="mt-6 space-y-2.5 text-xs text-gray-300 bg-[#121212] p-4 rounded-2xl border border-white/5 font-mono">
          <div className="flex items-start gap-3">
            <span className="flex items-center justify-center w-5 h-5 rounded-full bg-cyan-500/20 text-cyan-300 font-bold text-[10px] shrink-0 mt-0.5 border border-cyan-500/30">
              1
            </span>
            <span>Abra a câmera do smartphone (iOS ou Android) e enquadre o QR Code.</span>
          </div>
          <div className="flex items-start gap-3">
            <span className="flex items-center justify-center w-5 h-5 rounded-full bg-cyan-500/20 text-cyan-300 font-bold text-[10px] shrink-0 mt-0.5 border border-cyan-500/30">
              2
            </span>
            <span>Abra a página do microfone e comece a gravar áudios de voz.</span>
          </div>
          <div className="flex items-start gap-3">
            <span className="flex items-center justify-center w-5 h-5 rounded-full bg-cyan-500/20 text-cyan-300 font-bold text-[10px] shrink-0 mt-0.5 border border-cyan-500/30">
              3
            </span>
            <span>As gravações aparecem imediatamente no painel receptor.</span>
          </div>
        </div>

        {/* Actions */}
        <div className="mt-6 flex flex-col sm:flex-row gap-3">
          <button
            onClick={handleCopyLink}
            className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-full bg-white/5 hover:bg-white/10 text-gray-200 text-xs font-mono font-bold uppercase tracking-wider border border-white/10 transition-all"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-cyan-400" />
                <span className="text-cyan-300">Link Copiado!</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5 text-gray-400" />
                <span>Copiar Link</span>
              </>
            )}
          </button>

          <a
            href={mobileUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-2 py-2.5 px-5 rounded-full bg-cyan-500 hover:bg-cyan-400 text-black text-xs font-mono font-bold uppercase tracking-wider transition-all shadow-[0_0_15px_rgba(34,211,238,0.35)]"
          >
            <span>Abrir Aba Celular</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>
    </div>
  );
};
