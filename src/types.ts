export interface Track {
  id: string
  source: 'soundcloud' | 'local' | 'drive'
  title: string
  artist: string
  artwork?: string | null
  duration: number
  bpm?: number | null
  genre?: string | null
  access?: 'playable' | 'preview' | 'blocked'
  permalink?: string | null
  file?: File
  driveId?: string
}

export interface Playlist {
  id: string
  title: string
  count: number
  artwork?: string | null
}
