export interface Room {
  lastKind?: string;
  id: string;
  name: string;
  description: string;
  lastText: string | null;
  lastAuthor: string | null;
  lastSeq: number;
  count: number;
}
export interface Message {
  callMode?: string;
  callOutcome?: string;
  callCallerName?: string;
  callCalleeName?: string;
  kind?: "text" | "call";
  callId?: string | null;
  seq: number;
  id: string;
  roomId: string;
  participantId: string;
  author: string;
  text: string;
  date: string;
  attachment: string | null;
  replyId: string | null;
  replyText?: string | null;
  replyAuthor?: string | null;
}
export interface Page {
  items: Message[];
  cursor: number | null;
}
export interface RelayEvent {
  version: 1;
  id: number;
  kind: "room" | "message";
  roomId: string;
  seq?: number;
}

export interface User {
  id: string;
  username: string;
  name: string;
}
export interface Presence extends User {
  roomId: string;
  busy: boolean;
}
export interface Call {
  id: string;
  roomId: string;
  caller: string;
  callee: string;
  mode: "audio" | "video";
  state: "ringing" | "connecting" | "connected" | "ended";
  requested: number;
  accepted: number | null;
  connected: number | null;
  ended: number | null;
  outcome: string | null;
}
