// Alamat halaman yang memakai tampilan bersama (sama dengan file admin/*.php yang hanya berisi satu baris di versi PHP).
import { CATEGORIES, REPAIR_GROUPS, type Cat, type HolderType, type RepairGroup } from './config';

export type PageRoute =
  | { view: 'people'; ptype: HolderType }
  | { view: 'items'; cat: Cat }
  | { view: 'models'; cat: Cat }
  | { view: 'assignments'; cat: Cat }
  | { view: 'track'; cat: Cat }
  | { view: 'repairs'; group: RepairGroup };

const table: Record<string, PageRoute> = {
  teachers: { view: 'people', ptype: 'teacher' },
  students: { view: 'people', ptype: 'student' },
};
for (const [cat, c] of Object.entries(CATEGORIES) as [Cat, (typeof CATEGORIES)[Cat]][]) {
  table[c.url.replace('/admin/', '')] = { view: 'items', cat };
  if (c.models_url) table[c.models_url.replace('/admin/', '')] = { view: 'models', cat };
  if (c.assign_url) table[c.assign_url.replace('/admin/', '')] = { view: 'assignments', cat };
  if (c.track_url) table[c.track_url.replace('/admin/', '')] = { view: 'track', cat };
}
for (const [group, [, , url]] of Object.entries(REPAIR_GROUPS) as [RepairGroup, [string, string[], string]][]) {
  table[url.replace('/admin/', '')] = { view: 'repairs', group };
}

export function pageRoute(slug: string): PageRoute | null {
  return table[slug] ?? null;
}
