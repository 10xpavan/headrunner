// The built-in music: free tracks that allow use in games, including commercial use. Each one is credited
// in CREDITS.md and on the title screen. Files live in public/music/ (re-encoded smaller; nothing else changed).
// If the player adds their own songs, those are played instead.

export interface FreeTrack {
  name: string;
  file: string;
  bpm: number;
  credit: string;
}

const KM = "Kevin MacLeod (incompetech.com), CC BY 4.0";

/** Ordered by tempo, so each Mashup step moves to a track with a close tempo. The first one is the default loop. */
export const FREE_TRACKS: FreeTrack[] = [
  { name: "Digital Lemonade", file: "digital-lemonade.mp3", bpm: 120, credit: KM },
  { name: "Delightful D", file: "delightful-d.mp3", bpm: 120, credit: KM },
  { name: "Voltaic", file: "voltaic.mp3", bpm: 120, credit: KM },
  { name: "Voxel Revolution", file: "voxel-revolution.mp3", bpm: 122, credit: KM },
  { name: "Raving Energy", file: "raving-energy.mp3", bpm: 122, credit: KM },
  { name: "Brain Dance", file: "brain-dance.mp3", bpm: 124, credit: KM },
  { name: "Pookatori and Friends", file: "pookatori-and-friends.mp3", bpm: 124, credit: KM },
  { name: "Werq", file: "werq.mp3", bpm: 125, credit: KM },
  { name: "Realizer", file: "realizer.mp3", bpm: 125, credit: KM },
  { name: "Special Spotlight", file: "special-spotlight.mp3", bpm: 126, credit: KM },
  { name: "Laserpack", file: "laserpack.mp3", bpm: 128, credit: KM },
  { name: "Disco Medusae", file: "disco-medusae.mp3", bpm: 115, credit: KM },
  { name: "Newer Wave", file: "newer-wave.mp3", bpm: 110, credit: KM },
  { name: "Glitter Blast", file: "glitter-blast.mp3", bpm: 100, credit: KM },
  { name: "Aerosol of my Love", file: "aerosol-of-my-love.mp3", bpm: 100, credit: KM },
  // Indian-style tracks (sitar, bansuri, tabla grooves).
  { name: "Vadodora", file: "vadodora.mp3", bpm: 97, credit: KM },
  { name: "Naraina", file: "naraina.mp3", bpm: 81, credit: KM },
  { name: "Jalandhar", file: "jalandhar.mp3", bpm: 81, credit: KM },
];
