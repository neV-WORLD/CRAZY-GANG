export type LiveCall = {
  callId: string;
  roomId: string;
  kind: 'audio' | 'video';
  serverUrl: string;
  token: string;
  initiator: boolean;
  callerId?: string;
  callerName?: string;
};
