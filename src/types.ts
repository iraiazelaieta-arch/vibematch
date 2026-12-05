export interface Track {
  id: string
  source: 'soundcloud' | 'local' | 'drive' | 'demo'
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
  demoId?: string
}

export interface Playlist {
  id: string
  title: string
  count: number
  artwork?: string | null
}
