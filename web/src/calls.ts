export type CallInvite = {
  callId: string;
  roomId: string;
  kind: 'audio' | 'video';
  callerId?: string;
  callerName?: string;
};
export type LiveCall = CallInvite & {
  serverUrl: string;
  token: string;
  initiator: boolean;
};
