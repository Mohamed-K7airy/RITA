import { io, type Socket } from "socket.io-client";
import type { ChatMessage } from "@/api/types";

export interface StreamStartEvent {
  conversationId: string;
  messageId: string;
  seq: number;
}

export interface StreamChunkEvent {
  conversationId: string;
  messageId: string;
  chunk: string;
}

export interface StreamDoneEvent {
  conversationId: string;
  message: ChatMessage;
}

export interface StreamErrorEvent {
  conversationId: string;
  messageId: string;
  code: string;
}

export interface JobEvent {
  jobId: string;
  type: string;
  analysisId?: string;
}

export interface NotificationPushEvent {
  notificationId: string;
  userId?: string;
  type: string;
  titleKey?: string;
}

const SOCKET_URL =
  (import.meta.env.VITE_SOCKET_URL as string | undefined) || undefined;

let socketInstance: Socket | null = null;
let joinedOrgId: string | null = null;
let joinedConversationId: string | null = null;

export function getSocket(): Socket {
  if (!socketInstance) {
    socketInstance = io(SOCKET_URL, {
      withCredentials: true,
      transports: ["websocket", "polling"],
      autoConnect: false,
      reconnection: true,
      reconnectionAttempts: 8,
      reconnectionDelay: 1000,
    });

    // Automatically rejoin rooms after reconnect
    socketInstance.on("connect", () => {
      if (joinedOrgId) {
        socketInstance?.emit("org:join", joinedOrgId);
      }
      if (joinedConversationId) {
        socketInstance?.emit("conversation:join", joinedConversationId);
      }
    });
  }
  return socketInstance;
}

export function connectSocket(organizationId?: string | null): Socket {
  const sock = getSocket();
  if (organizationId) {
    joinedOrgId = organizationId;
  }
  if (!sock.connected) {
    sock.connect();
  } else if (organizationId) {
    sock.emit("org:join", organizationId);
  }
  return sock;
}

export function disconnectSocket(): void {
  joinedOrgId = null;
  joinedConversationId = null;
  if (socketInstance) {
    socketInstance.disconnect();
  }
}

export function joinConversationRoom(conversationId: string): Promise<boolean> {
  const sock = getSocket();
  if (joinedConversationId && joinedConversationId !== conversationId) {
    sock.emit("conversation:leave", joinedConversationId);
  }
  joinedConversationId = conversationId;
  if (!sock.connected) {
    sock.connect();
    return Promise.resolve(false);
  }
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => resolve(false), 1500);
    sock.emit("conversation:join", conversationId, (ack?: { ok?: boolean }) => {
      window.clearTimeout(timer);
      resolve(Boolean(ack?.ok));
    });
  });
}

export function leaveConversationRoom(conversationId?: string): void {
  const target = conversationId ?? joinedConversationId;
  if (!target) return;
  if (socketInstance?.connected) {
    socketInstance.emit("conversation:leave", target);
  }
  if (joinedConversationId === target) {
    joinedConversationId = null;
  }
}
