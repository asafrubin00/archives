/** Lower case, accents and punctuation gone, spaces collapsed: "J.R.R. Tolkien" and "J. R. R. Tolkien" both become "j r r tolkien". */
export const norm = (s: string) =>
  s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/** Matching key for names: initials run together, so "JRR Tolkien", "J.R.R. Tolkien" and "J. R. R. Tolkien" are one. */
export const nameKey = (s: string) => norm(s).replace(/\b([a-z]) (?=[a-z]\b)/g, '$1').replace(/\s+/g, ' ');

export const uid = () => crypto.randomUUID();
export const now = () => new Date().toISOString();
export const today = () => new Date().toISOString().slice(0, 10);

/** Title without a leading article, for sorting: "The Road" sorts under R. */
export const sortTitle = (t: string) => t.trim().replace(/^(the|a|an)\s+/i, '');

/** A steady colour from a string, for typographic covers when there's no image. */
const COVER_COLOURS: [string, string][] = [
  ['#5B1F24', '#EAD9B8'], ['#1E3A2F', '#E3D7BC'], ['#1F3A4D', '#E9DFC8'], ['#2C3E57', '#F0C987'], ['#3A2A1A', '#E7B565'],
  ['#6B2E2A', '#F1E3D3'], ['#2B2B2B', '#D9B26F'], ['#3F4A3C', '#DCE3CF'], ['#22324A', '#E8D9B5'], ['#4B4F57', '#E6E2DA'],
  ['#8C3B4A', '#F4E6E0'], ['#B07A3A', '#2A1A0C'], ['#20546B', '#F2E8D0'], ['#6E4A2A', '#F1E3C8'],
];
export function coverColours(key: string): [string, string] {
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  return COVER_COLOURS[h % COVER_COLOURS.length];
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-GB')} ${n === 1 ? one : many}`;
