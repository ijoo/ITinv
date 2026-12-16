// Filter halaman daftar dari query string. Dipakai halaman (tampilan) dan /do (aksi "pilih semua hasil filter"),
// jadi keduanya selalu membaca filter dengan cara yang sama.
import { ASSIGN_SORTS, ITEM_SORTS, sortParam, type Filters } from './inventory';
import { CATEGORIES, GRADES, HOLDERS, ITEM_STATUS, catHas, type Cat, type HolderType } from './config';
import { clean, int, str } from './util';

type Q = Record<string, string | undefined> | URLSearchParams;
const get = (q: Q, k: string): string => (q instanceof URLSearchParams ? q.get(k) ?? '' : q[k] ?? '');

export function peopleFilters(ptype: HolderType, q: Q): Filters {
  const h = HOLDERS[ptype];
  const student = ptype === 'student';
  const f: Filters = {
    q: clean(get(q, 'q'), 100),
    level: student ? '' : int(get(q, 'level')) || '',
    status: h.status[get(q, 'status')] ? get(q, 'status') : '',
    holding: ['0', '1'].includes(get(q, 'holding')) ? get(q, 'holding') : '',
  };
  if (student) {
    const cohort = get(q, 'cohort');
    f.cohort = cohort === 'none' ? 'none' : int(cohort) || '';
    const grade = get(q, 'grade');
    f.grade = grade === 'none' ? 'none' : GRADES.includes(int(grade)) ? int(grade) : '';
  }
  return f;
}

export function itemFilters(cat: Cat, q: Q): Filters {
  const c = CATEGORIES[cat];
  const status = get(q, 'status');
  return {
    q: clean(get(q, 'q'), 100),
    status: ITEM_STATUS[status] || status === 'problem' ? status : '',
    brand: clean(get(q, 'brand'), 60),
    year: int(get(q, 'year')) || '',
    room: catHas(cat, 'room') ? clean(get(q, 'room'), 60) : '',
    level: c.kind === 'assign' && c.holder === 'teacher' ? int(get(q, 'level')) || '' : '',
    sort: sortParam(get(q, 'sort'), ITEM_SORTS, 'label'),
  };
}

export function assignmentFilters(cat: Cat, q: Q): Filters {
  const c = CATEGORIES[cat];
  const h = HOLDERS[c.holder!];
  const teacher = c.holder === 'teacher';
  return {
    tab: get(q, 'tab') === 'all' ? 'all' : '',
    q: clean(get(q, 'q'), 100),
    level: teacher ? int(get(q, 'level')) || '' : '',
    cohort: teacher ? '' : int(get(q, 'cohort')) || '',
    hstatus: h.status[get(q, 'hstatus')] ? get(q, 'hstatus') : '',
    sort: sortParam(get(q, 'sort'), ASSIGN_SORTS, '-date'),
  };
}

export function repairFilters(q: Q): Filters {
  const tab = get(q, 'tab');
  return {
    tab: ['done', 'all'].includes(tab) ? tab : '',
    q: clean(get(q, 'q'), 100),
    item: int(get(q, 'item')) || '',
  };
}

/** Filter tanpa nilai kosong (untuk "sesuai filter?"). */
export function isFiltered(f: Filters, ignore: string[] = ['sort']): boolean {
  return Object.entries(f).some(([k, v]) => !ignore.includes(k) && str(v) !== '');
}

export function without(f: Filters, keys: string[]): Filters {
  return Object.fromEntries(Object.entries(f).filter(([k]) => !keys.includes(k)));
}
