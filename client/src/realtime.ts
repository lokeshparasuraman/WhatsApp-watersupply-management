import { useEffect, useRef } from 'react';
import * as signalR from '@microsoft/signalr';

let sharedConnection: signalR.HubConnection | null = null;
let startPromise: Promise<void> | null = null;

export function getRealtimeConnection(): signalR.HubConnection {
  if (!sharedConnection) {
    sharedConnection = new signalR.HubConnectionBuilder()
      .withUrl('/hubs/waters')
      .withAutomaticReconnect([0, 2000, 5000, 10000, 30000])
      .configureLogging(signalR.LogLevel.Warning)
      .build();
  }
  return sharedConnection;
}

export function ensureRealtimeStarted(): Promise<void> {
  const conn = getRealtimeConnection();
  if (conn.state === signalR.HubConnectionState.Connected) {
    return Promise.resolve();
  }
  if (conn.state === signalR.HubConnectionState.Connecting && startPromise) {
    return startPromise;
  }
  startPromise = conn
    .start()
    .catch(() => {
      // Automatic reconnect or subsequent retry handles transient unavailability.
    })
    .finally(() => {
      startPromise = null;
    });
  return startPromise;
}

export function useRealtimeEvent<T = unknown>(eventName: string, handler: (payload: T) => void) {
  const handlerRef = useRef(handler);
  handlerRef.current = handler;

  useEffect(() => {
    const conn = getRealtimeConnection();
    const listener = (payload: T) => handlerRef.current(payload);
    conn.on(eventName, listener);
    void ensureRealtimeStarted();

    return () => {
      conn.off(eventName, listener);
    };
  }, [eventName]);
}
