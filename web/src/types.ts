export type Member = { id: string; nickname: string; status: string; color: string; avatar: string | null; role: string; expression?: string | null };
export type Room = { id: string; kind: 'general' | 'theme' | 'dm'; name: string; emoji: string; parentId?: string | null; backgroundId?: string | null; backgroundPosition?: string | null; backgroundSize?: 'cover' | 'contain' | null; peer: string | null; unread: number; level: 'all' | 'mentions' | 'none'; last: { body: string; at: string; userId: string } | null };
export type Attachment = { id: string; category: string; filename: string; mime: string; size: number };
export type Message = {
  id: string; seq: number; room_id: string; user_id: string; client_id: string; body: string; sticker: string | null; expression: string | null;
  reply_to: string | null; created_at: string; edited_at: string | null; deleted_at: string | null; pinned_at: string | null;
  quote: { id: string; userId: string; body: string | null } | null; attachments: Attachment[]; reactions: { emoji: string; count: number; users: string[] }[];
  receipts?: { total: number; delivered: number; read: number };
};
export type Activity = { id: number; kind: 'mention' | 'reply' | 'dm' | 'reaction'; roomId: string; messageId: string; seq: number; actorId: string; emoji: string | null; at: string; read: boolean; preview: string | null };
export type Prefs = { theme?: 'holo' | 'ember'; sound?: boolean; notify?: boolean; push?: boolean; presence?: boolean; dataSaver?: boolean; compress?: boolean; reduceMotion?: boolean; expression?: string;
  readReceipts?: boolean; hidePreview?: boolean; dnd?: boolean; priorityGroupNotifications?: boolean; soundOpenRoom?: boolean; soundDm?: boolean; soundRoom?: boolean; soundMention?: boolean; soundActivity?: boolean; volume?: number; quietStart?: string; quietEnd?: string };
export type Me = {
  id: string; nickname: string; role: string; csrf: string; status: string; bio: string; color: string; avatar: string | null; prefs: Prefs;
  permissions: Record<string, boolean>; limits: { maxFileSize: number; media: boolean; disabledTypes: string[]; allowNicknameChange: boolean }; vapidPublicKey: string | null;
};
export type Boot = { groupName: string; appearance: { globalBackgroundId: string | null; globalBackgroundPosition: string; globalBackgroundSize: 'cover' | 'contain' }; members: Member[]; rooms: Room[]; blocks: { id: string; kind: 'block' | 'mute' }[]; stickers: { id: string; name: string }[]; online: string[] };
