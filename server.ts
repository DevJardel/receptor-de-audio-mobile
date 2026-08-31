import "dotenv/config";
import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI } from "@google/genai";
import crypto from "crypto";

const app = express();
const PORT = Number(process.env.PORT) || 3000;

// Total audio storage cap per room (bytes). Since audios live in RAM only,
// this protects the server from running out of memory. Oldest already-heard
// audios are evicted first when a new upload would exceed the cap.
const MAX_ROOM_STORAGE_BYTES = (Number(process.env.STORAGE_LIMIT_MB) || 150) * 1024 * 1024;

// In-memory session tokens (maps token string to expiration time in ms)
const sessionTokens: Map<string, number> = new Map();
const SESSION_DURATION_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

// Generate a random session token
function generateToken(): string {
  return crypto.randomBytes(32).toString("hex");
}

// Middleware: Validate session token for API routes (skip for /api/auth/*, /api/health, and static files)
function requireValidSession(req: express.Request, res: express.Response, next: express.NextFunction) {
  const expectedPassword = process.env.APP_PASSWORD;

  // If no password configured, open access to all
  if (!expectedPassword) return next();

  // Only protect /api/* routes (except auth endpoints)
  if (!req.path.startsWith("/api/")) return next();

  // Skip auth check for auth endpoints and health check
  if (req.path === "/api/auth/login" || req.path === "/api/auth/verify" || req.path === "/api/auth/logout" || req.path === "/api/health") {
    return next();
  }

  // For protected API routes, check bearer token
  const authHeader = req.headers.authorization || "";
  const [scheme, token] = authHeader.split(" ");

  if (scheme === "Bearer" && token) {
    const expiresAt = sessionTokens.get(token);
    if (expiresAt && expiresAt > Date.now()) {
      // Token is valid, extend its expiration
      sessionTokens.set(token, Date.now() + SESSION_DURATION_MS);
      return next();
    }
  }

  res.status(401).json({ error: "Não autenticado. Por favor, faça login." });
}
app.use(requireValidSession);

// Set user limits for audio payload (e.g. up to 50MB for longer voice recordings)
app.use(express.json({ limit: "50mb" }));
app.use(express.urlencoded({ limit: "50mb", extended: true }));

// In-memory store for audio items by room
export interface StoredAudio {
  id: string;
  roomId: string;
  title: string;
  senderName: string;
  senderDevice: string;
  duration: number; // in seconds
  mimeType: string;
  audioBase64: string; // data URI or raw base64
  sizeBytes: number;
  notes?: string;
  tags?: string[];
  isFavorite?: boolean;
  played?: boolean; // whether the receiver has already auto-played this in the queue
  transcription?: string;
  summary?: string;
  sentiment?: string;
  actionItems?: string[];
  createdAt: string;
}

// In-memory data store with default demo room
const audioStore: Map<string, StoredAudio> = new Map();
const sseClients: Map<string, Set<express.Response>> = new Map();

// Sum of stored audio bytes for a room
function getRoomStorageBytes(roomId: string): number {
  let total = 0;
  for (const audio of audioStore.values()) {
    if (audio.roomId === roomId) total += audio.sizeBytes || 0;
  }
  return total;
}

// Free up space in a room by deleting the oldest already-heard audios first
// (then oldest overall if still needed) until there's room for `incomingBytes`.
function evictRoomStorageIfNeeded(roomId: string, incomingBytes: number) {
  const limit = MAX_ROOM_STORAGE_BYTES;
  if (getRoomStorageBytes(roomId) + incomingBytes <= limit) return;

  const roomAudios = Array.from(audioStore.values())
    .filter((a) => a.roomId === roomId)
    .sort((a, b) => {
      // Already-played audios go first (safer to evict), then oldest first.
      if (!!a.played !== !!b.played) return a.played ? -1 : 1;
      return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    });

  for (const audio of roomAudios) {
    if (getRoomStorageBytes(roomId) + incomingBytes <= limit) break;
    audioStore.delete(audio.id);
    broadcastToRoom(roomId, "audio_deleted", { id: audio.id, reason: "storage_limit" });
  }
}

// Helper to broadcast SSE to room subscribers
function broadcastToRoom(roomId: string, eventType: string, data: any) {
  const clients = sseClients.get(roomId);
  if (!clients || clients.size === 0) return;
  const payload = `event: ${eventType}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const client of clients) {
    try {
      client.write(payload);
    } catch {
      clients.delete(client);
    }
  }
}

// Lazy Gemini client helper
let aiClient: GoogleGenAI | null = null;
function getGeminiClient(): GoogleGenAI | null {
  if (!process.env.GEMINI_API_KEY) {
    return null;
  }
  if (!aiClient) {
    aiClient = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    });
  }
  return aiClient;
}

// Seed a sample audio greeting if empty
function seedSampleAudio() {
  const sampleId = "sample-welcome-audio";
  if (!audioStore.has(sampleId)) {
    // A clean short chime / sample metadata
    audioStore.set(sampleId, {
      id: sampleId,
      roomId: "demo-recepcao",
      title: "Boas-vindas ao Receptor de Áudio",
      senderName: "Celular Exemplo (iPhone)",
      senderDevice: "iPhone 15 Pro • Safari Mobile",
      duration: 8.5,
      mimeType: "audio/webm",
      audioBase64: "", // Frontend falls back or synthesizes if empty
      sizeBytes: 94200,
      notes: "Áudio de demonstração do sistema para testar player e transcrição.",
      tags: ["Boas-vindas", "Exemplo"],
      isFavorite: true,
      played: true, // demo greeting shouldn't trigger autoplay (has no real audio data)
      transcription: "Olá! Este é um áudio de exemplo recebido do celular. O sistema suporta gravações diretas do microfone do smartphone e envio de arquivos em tempo real.",
      summary: "Mensagem de boas-vindas demonstrando o recebimento em tempo real de áudios de celular para o computador.",
      createdAt: new Date(Date.now() - 1000 * 60 * 5).toISOString(),
    });
  }
}
seedSampleAudio();

// API Endpoints

// 1. Health check
app.get("/api/health", (req, res) => {
  res.json({
    status: "ok",
    hasGeminiKey: !!process.env.GEMINI_API_KEY,
    hasAppPassword: !!process.env.APP_PASSWORD,
    isProductionEnv,
    totalAudios: audioStore.size,
    timestamp: new Date().toISOString(),
  });
});

// 1.5. Authentication endpoints
// POST /api/auth/login - Validate password and return session token
app.post("/api/auth/login", (req, res) => {
  const expectedPassword = process.env.APP_PASSWORD;
  console.log("[AUTH] POST /api/auth/login - Password configured:", !!expectedPassword);

  if (!expectedPassword) {
    // No password configured, reject this call
    console.log("[AUTH] No password configured, rejecting login attempt");
    return res.status(400).json({ error: "Autenticação não está ativada no servidor." });
  }

  const { password } = req.body;
  if (!password) {
    console.log("[AUTH] No password provided in request");
    return res.status(400).json({ error: "Senha necessária." });
  }

  console.log("[AUTH] Validating password...");
  // Constant-time comparison
  const a = Buffer.from(password);
  const b = Buffer.from(expectedPassword);
  const match = a.length === b.length && crypto.timingSafeEqual(a, b);

  if (!match) {
    console.log("[AUTH] Password mismatch");
    return res.status(401).json({ error: "Senha incorreta." });
  }

  console.log("[AUTH] Password correct, generating token");
  // Generate and store token
  const token = generateToken();
  sessionTokens.set(token, Date.now() + SESSION_DURATION_MS);

  console.log("[AUTH] Token generated and stored:", token.substring(0, 8) + "...");
  res.json({ token, expiresIn: SESSION_DURATION_MS });
});

// GET /api/auth/verify - Check if token is still valid
app.get("/api/auth/verify", (req, res) => {
  const expectedPassword = process.env.APP_PASSWORD;

  if (!expectedPassword) {
    return res.json({ authenticated: true }); // No password = always authenticated
  }

  const authHeader = req.headers.authorization || "";
  const [scheme, token] = authHeader.split(" ");

  if (scheme === "Bearer" && token) {
    const expiresAt = sessionTokens.get(token);
    if (expiresAt && expiresAt > Date.now()) {
      return res.json({ authenticated: true, expiresAt });
    }
  }

  res.json({ authenticated: false });
});

// POST /api/auth/logout - Invalidate token
app.post("/api/auth/logout", (req, res) => {
  const authHeader = req.headers.authorization || "";
  const [scheme, token] = authHeader.split(" ");

  if (scheme === "Bearer" && token) {
    sessionTokens.delete(token);
  }

  res.json({ success: true });
});

// 2. SSE Stream for real-time incoming audio notifications
app.get("/api/events", (req, res) => {
  const roomId = (req.query.roomId as string) || "default";

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders?.();

  if (!sseClients.has(roomId)) {
    sseClients.set(roomId, new Set());
  }
  sseClients.get(roomId)!.add(res);

  // Send initial handshake
  res.write(`event: connected\ndata: ${JSON.stringify({ roomId, connectedAt: new Date().toISOString() })}\n\n`);

  // Heartbeat every 25s to keep connection alive
  const heartbeat = setInterval(() => {
    try {
      res.write(": heartbeat\n\n");
    } catch {
      clearInterval(heartbeat);
    }
  }, 25000);

  req.on("close", () => {
    clearInterval(heartbeat);
    const clients = sseClients.get(roomId);
    if (clients) {
      clients.delete(res);
      if (clients.size === 0) {
        sseClients.delete(roomId);
      }
    }
  });
});

// 3. List audios for a room
app.get("/api/audios", (req, res) => {
  const roomId = (req.query.roomId as string) || "default";
  const allAudios: StoredAudio[] = [];

  for (const audio of audioStore.values()) {
    if (audio.roomId === roomId || roomId === "all") {
      // Don't send massive audioBase64 in list view if not requested to save bandwidth
      allAudios.push({
        ...audio,
        // keep audioBase64 available for instant playback in single SPA
      });
    }
  }

  // Sort by latest first
  allAudios.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  res.json({ audios: allAudios });
});

// 4. Upload Audio from Mobile / Browser
app.post("/api/audios", (req, res) => {
  try {
    const {
      roomId = "default",
      title,
      senderName = "Celular",
      senderDevice = "Dispositivo Móvel",
      duration = 0,
      mimeType = "audio/webm",
      audioBase64,
      notes = "",
      tags = [],
    } = req.body;

    if (!audioBase64) {
      return res.status(400).json({ error: "Dados de áudio não fornecidos." });
    }

    const id = "aud_" + crypto.randomBytes(8).toString("hex");
    const cleanBase64 = audioBase64.startsWith("data:") ? audioBase64 : `data:${mimeType};base64,${audioBase64}`;
    const approximateSize = Math.round((cleanBase64.length * 3) / 4);

    if (approximateSize > MAX_ROOM_STORAGE_BYTES) {
      return res.status(413).json({
        error: `Áudio maior que o limite total de armazenamento da sala (${Math.round(MAX_ROOM_STORAGE_BYTES / 1024 / 1024)}MB).`,
      });
    }
    evictRoomStorageIfNeeded(roomId, approximateSize);

    const newAudio: StoredAudio = {
      id,
      roomId,
      title: title && title.trim() ? title.trim() : `Áudio Celular #${Math.floor(1000 + Math.random() * 9000)}`,
      senderName: senderName.trim() || "Celular",
      senderDevice: senderDevice.trim() || "Dispositivo Móvel",
      duration: Number(duration) || 0,
      mimeType,
      audioBase64: cleanBase64,
      sizeBytes: approximateSize,
      notes: notes || "",
      tags: Array.isArray(tags) ? tags : [],
      isFavorite: false,
      played: false, // enters the auto-play queue until the receiver plays it
      createdAt: new Date().toISOString(),
    };

    audioStore.set(id, newAudio);

    // Broadcast new audio event via SSE. Devices on different Wi-Fi/networks
    // all hit this same server, so simultaneous uploads simply land here one
    // request at a time (Node handles them sequentially) and queue up in
    // createdAt order for the receiver to auto-play, one at a time.
    broadcastToRoom(roomId, "new_audio", {
      audio: newAudio,
      message: `Novo áudio recebido de ${newAudio.senderName}!`,
    });

    res.status(201).json({
      success: true,
      audio: newAudio,
      message: "Áudio recebido com sucesso!",
    });
  } catch (error: any) {
    console.error("Erro ao salvar áudio:", error);
    res.status(500).json({ error: "Falha ao processar e salvar o áudio." });
  }
});

// 5. Get single audio or stream audio binary
app.get("/api/audios/:id", (req, res) => {
  const audio = audioStore.get(req.params.id);
  if (!audio) {
    return res.status(404).json({ error: "Áudio não encontrado." });
  }
  res.json({ audio });
});

// 6. Audio Raw Stream for audio element
app.get("/api/audios/:id/stream", (req, res) => {
  const audio = audioStore.get(req.params.id);
  if (!audio || !audio.audioBase64) {
    return res.status(404).send("Áudio não encontrado");
  }

  const base64Data = audio.audioBase64.includes(",")
    ? audio.audioBase64.split(",")[1]
    : audio.audioBase64;
  const buffer = Buffer.from(base64Data, "base64");

  res.setHeader("Content-Type", audio.mimeType || "audio/webm");
  res.setHeader("Content-Length", buffer.length);
  res.setHeader("Accept-Ranges", "bytes");
  res.send(buffer);
});

// 7. Update audio metadata (rename, tags, favorite, notes)
app.patch("/api/audios/:id", (req, res) => {
  const audio = audioStore.get(req.params.id);
  if (!audio) {
    return res.status(404).json({ error: "Áudio não encontrado." });
  }

  const { title, tags, notes, isFavorite, played } = req.body;
  if (title !== undefined) audio.title = title;
  if (tags !== undefined) audio.tags = tags;
  if (notes !== undefined) audio.notes = notes;
  if (isFavorite !== undefined) audio.isFavorite = Boolean(isFavorite);
  if (played !== undefined) audio.played = Boolean(played);

  audioStore.set(audio.id, audio);

  broadcastToRoom(audio.roomId, "audio_updated", { audio });
  res.json({ success: true, audio });
});

// 8. Delete audio
app.delete("/api/audios/:id", (req, res) => {
  const audio = audioStore.get(req.params.id);
  if (!audio) {
    return res.status(404).json({ error: "Áudio não encontrado." });
  }

  audioStore.delete(req.params.id);
  broadcastToRoom(audio.roomId, "audio_deleted", { id: req.params.id });
  res.json({ success: true, message: "Áudio excluído com sucesso." });
});

// 9. Clear all audios in a room
app.delete("/api/audios", (req, res) => {
  const roomId = (req.query.roomId as string) || "default";
  let count = 0;
  for (const [id, audio] of audioStore.entries()) {
    if (audio.roomId === roomId) {
      audioStore.delete(id);
      count++;
    }
  }
  broadcastToRoom(roomId, "audios_cleared", { roomId, count });
  res.json({ success: true, count, message: `${count} áudios removidos.` });
});

// 10. AI Transcription Endpoint (Gemini 3.5 Transcribe / Gemini 3.7 Flash)
app.post("/api/ai/transcribe", async (req, res) => {
  try {
    const { audioId, language = "pt-BR" } = req.body;
    const audio = audioStore.get(audioId);

    if (!audio) {
      return res.status(404).json({ error: "Áudio não encontrado." });
    }

    if (!audio.audioBase64) {
      return res.json({
        transcription: audio.transcription || "Áudio de demonstração sem gravação binária.",
      });
    }

    const ai = getGeminiClient();
    if (!ai) {
      // Fallback helpful simulation if API key is not yet set
      const simulatedText = audio.transcription || `[Transcrição Local] Gravação de ${audio.duration.toFixed(1)}s recebida do ${audio.senderName} (${audio.senderDevice}). Para transcrição profunda com IA, configure sua GEMINI_API_KEY no painel Secrets.`;
      audio.transcription = simulatedText;
      return res.json({
        transcription: simulatedText,
        source: "fallback",
        message: "Chave Gemini não detectada. Transcrição padrão aplicada.",
      });
    }

    const rawBase64 = audio.audioBase64.includes(",")
      ? audio.audioBase64.split(",")[1]
      : audio.audioBase64;
    
    // Normalize audio mime type for Gemini
    let mime = audio.mimeType || "audio/webm";
    if (mime.includes(";")) mime = mime.split(";")[0];
    if (mime === "audio/mp4" || mime === "audio/m4a") mime = "audio/mp4";
    if (mime === "audio/mpeg" || mime === "audio/mp3") mime = "audio/mp3";
    if (mime === "audio/ogg") mime = "audio/ogg";
    if (mime === "audio/wav" || mime === "audio/x-wav") mime = "audio/wav";

    const promptText = `Você é um especialista em transcrição de áudios de voz e mensagens de celular em português (${language}). Transcreva palavra por palavra de forma fiel, corrigindo apenas pontuação e pausas naturais. Se houver ruídos ou termos inaudíveis, indique [inaudível]. Retorne apenas a transcrição do áudio, sem introduções.`;

    const response = await ai.models.generateContent({
      model: "gemini-3.5-transcribe",
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: mime,
              data: rawBase64,
            },
          },
          { text: promptText },
        ],
      },
    });

    const transcription = response.text?.trim() || "Não foi possível transcrever a fala no áudio.";
    audio.transcription = transcription;
    audioStore.set(audio.id, audio);

    broadcastToRoom(audio.roomId, "audio_updated", { audio });
    res.json({ transcription, source: "gemini-3.5-transcribe" });
  } catch (error: any) {
    console.error("Erro na transcrição Gemini:", error);
    res.status(500).json({
      error: "Erro ao gerar transcrição com Gemini.",
      details: error.message || String(error),
    });
  }
});

// 11. AI Summary & Action Items
app.post("/api/ai/summarize", async (req, res) => {
  try {
    const { audioId } = req.body;
    const audio = audioStore.get(audioId);

    if (!audio) {
      return res.status(404).json({ error: "Áudio não encontrado." });
    }

    const transcriptionText = audio.transcription;
    if (!transcriptionText) {
      return res.status(400).json({ error: "É necessário transcrever o áudio antes de resumir." });
    }

    const ai = getGeminiClient();
    if (!ai) {
      audio.summary = `Resumo automático: Gravação de voz com duração de ${audio.duration.toFixed(1)} segundos, enviada por ${audio.senderName}.`;
      audio.actionItems = ["Ouvir o áudio na íntegra", "Arquivar ou exportar notas"];
      return res.json({
        summary: audio.summary,
        actionItems: audio.actionItems,
      });
    }

    const prompt = `Analise o texto deste áudio recebido de um celular e retorne um JSON com os seguintes campos:
- "summary": Um resumo conciso e direto em 1 a 3 frases em português.
- "sentiment": O tom/sentimento geral (ex: "Profissional", "Urgente", "Amigável", "Informativo", "Dúvida").
- "actionItems": Uma lista de 1 a 4 itens de ação ou pontos principais mencionados no áudio.
- "suggestedTitle": Um título curto (3 a 6 palavras) que melhor descreve o assunto do áudio.

Texto do áudio:
"""${transcriptionText}"""`;

    const response = await ai.models.generateContent({
      model: "gemini-3.7-flash",
      contents: prompt,
      config: {
        responseMimeType: "application/json",
      },
    });

    const parsed = JSON.parse(response.text || "{}");
    audio.summary = parsed.summary || "Resumo concluído.";
    audio.sentiment = parsed.sentiment || "Neutro";
    audio.actionItems = Array.isArray(parsed.actionItems) ? parsed.actionItems : [];
    if (parsed.suggestedTitle && (!audio.title || audio.title.startsWith("Áudio Celular"))) {
      audio.title = parsed.suggestedTitle;
    }

    audioStore.set(audio.id, audio);
    broadcastToRoom(audio.roomId, "audio_updated", { audio });

    res.json({
      summary: audio.summary,
      sentiment: audio.sentiment,
      actionItems: audio.actionItems,
      suggestedTitle: parsed.suggestedTitle,
    });
  } catch (error: any) {
    console.error("Erro no resumo AI:", error);
    res.status(500).json({ error: "Erro ao gerar resumo inteligente." });
  }
});

// Vite middleware & Production setup.
// Render always sets RENDER=true on every service, regardless of whether
// NODE_ENV=production was configured for this instance — use it as a
// reliable fallback so the app never accidentally serves Vite's dev server
// (which blocks unknown hosts) on a deployed environment.
const isProductionEnv = process.env.NODE_ENV === "production" || !!process.env.RENDER;

async function startServer() {
  if (!isProductionEnv) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`[Receptor de Áudio Mobile] Servidor ativo em http://0.0.0.0:${PORT}`);
  });
}

startServer();
