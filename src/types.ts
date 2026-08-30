export interface AudioItem {
  id: string;
  roomId: string;
  title: string;
  senderName: string;
  senderDevice: string;
  duration: number; // in seconds
  mimeType: string;
  audioBase64: string;
  sizeBytes: number;
  notes?: string;
  tags?: string[];
  isFavorite?: boolean;
  played?: boolean;
  transcription?: string;
  summary?: string;
  sentiment?: string;
  actionItems?: string[];
  createdAt: string;
}

export type AppMode = "receiver" | "sender";

export interface FilterOptions {
  search: string;
  tag: string;
  onlyFavorites: boolean;
  sortBy: "latest" | "oldest" | "duration_desc" | "duration_asc";
}

export interface RoomSession {
  roomId: string;
  name?: string;
  createdDate: string;
  audiosCount: number;
}
