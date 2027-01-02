export const PERMISSIONS = {
  send_text: 'Envoyer du texte', repeat: 'Répéter un même message', send_links: 'Envoyer des liens',
  send_images: 'Images', send_gif: 'GIF', send_video: 'Vidéos', send_audio: 'Fichiers audio', send_voice: 'Notes vocales',
  send_documents: 'Documents', send_stickers: 'Stickers', mention: 'Mentions', react: 'Réactions', dm: 'Messages privés',
  edit_own: 'Modifier ses messages', delete_own: 'Supprimer ses messages', delete_any: 'Supprimer les messages des autres',
  pin: 'Épingler', manage_rooms: 'Gérer les salons', manage_members: 'Inviter et gérer les membres',
} as const;
export type Permission = keyof typeof PERMISSIONS;
const ADMIN_ONLY: Permission[] = ['delete_any', 'pin', 'manage_rooms', 'manage_members'];
export function defaultAllowed(role: string, p: Permission) {
  return role === 'owner' || role === 'admin' || !ADMIN_ONLY.includes(p);
}
export const EXPRESSIONS = {
  rire: '😄', fou_rire: '🤣', choc: '😱', colere: '😡', doute: '🤨',
  provocation: '😏', joie: '🥳', fatigue: '🥱', impassible: '😐',
  tendresse: '🥰', tristesse: '😢', clin_oeil: '😉', gene: '😳',
  larmes: '😭', furieux: '😠',
} as const;
export const STICKERS = ['gg', 'mdr', 'choc', 'feu', 'couronne', 'dunk', 'popcorn', 'manette'] as const;
export const REACTIONS = ['🔥', '😂', '❤️', '👍', '😮', '😢', '👑', '🏀'];
