import { io, Socket } from 'socket.io-client';
import { getAuthToken } from './api.service';

let socket: Socket | null = null;

export const connectSocket = (onEvent: (event: string, payload: unknown) => void): Socket | null => {
  const token = getAuthToken();
  if (!token) return null;

  if (socket) {
    socket.disconnect();
    socket = null;
  }

  const baseUrl = import.meta.env.VITE_API_URL || window.location.origin;
  socket = io(baseUrl, {
    auth: { token },
    transports: ['websocket', 'polling'],
  });

  const events = ['ticket:created', 'ticket:updated', 'ticket:assigned', 'ticket:merged', 'comment:added'];
  events.forEach((evt) => {
    socket?.on(evt, (payload: unknown) => onEvent(evt, payload));
  });

  return socket;
};

export const disconnectSocket = () => {
  if (socket) {
    socket.disconnect();
    socket = null;
  }
};
