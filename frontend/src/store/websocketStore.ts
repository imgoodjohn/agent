import { create } from 'zustand'
import { io, Socket } from 'socket.io-client'

interface WebSocketState {
  socket: Socket | null
  connected: boolean
  connect: (token: string) => void
  disconnect: () => void
}

export const useWebSocketStore = create<WebSocketState>((set, get) => ({
  socket: null,
  connected: false,

  connect: (token: string) => {
    const socket = io('http://localhost:3000', {
      auth: { token },
      transports: ['websocket'],
    })

    socket.on('connect', () => {
      console.log('WebSocket connected')
      set({ connected: true })
    })

    socket.on('disconnect', () => {
      console.log('WebSocket disconnected')
      set({ connected: false })
    })

    set({ socket })
  },

  disconnect: () => {
    const { socket } = get()
    if (socket) {
      socket.disconnect()
      set({ socket: null, connected: false })
    }
  },
}))
