export type Member = { id: string; nickname: string; status: string; color: string; avatar: string | null; role: string };
export type Room = { id: string; kind: 'general' | 'theme' | 'dm'; name: string; emoji: string; peer: string | null; unread: number; last: { body: string; at: string; userId: string } | null };
export type Attachment = { id: string; category: string; filename: string; mime: string; size: number };
export type Message = {
  id: string; seq: number; room_id: string; user_id: string; client_id: string; body: string; sticker: string | null; expression: string | null;
  reply_to: string | null; created_at: string; edited_at: string | null; deleted_at: string | null; pinned_at: string | null;
  quote: { id: string; userId: string; body: string | null } | null; attachments: Attachment[]; reactions: { emoji: string; count: number; users: string[] }[];
};
export type Prefs = { theme?: 'holo' | 'ember'; sound?: boolean; notify?: boolean; push?: boolean; presence?: boolean; dataSaver?: boolean; compress?: boolean; reduceMotion?: boolean; expression?: string };
export type Me = {
  id: string; nickname: string; role: string; csrf: string; status: string; color: string; avatar: string | null; prefs: Prefs;
  permissions: Record<string, boolean>; limits: { maxFileSize: number; media: boolean; disabledTypes: string[]; allowNicknameChange: boolean }; vapidPublicKey: string | null;
};
export type Boot = { members: Member[]; rooms: Room[]; blocks: { id: string; kind: 'block' | 'mute' }[]; stickers: { id: string; name: string }[]; online: string[] };
