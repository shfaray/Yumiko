declare module 'mux.js' {
  const mux: {
    mp4: {
      Transmuxer: new () => {
        on: (event: 'data', listener: (piece: { initSegment: Uint8Array; data: Uint8Array }) => void) => void
        push: (data: Uint8Array) => void
        flush: () => void
      }
    }
  }
  export default mux
}
