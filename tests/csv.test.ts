import { describe, expect, it } from 'vitest';
import { csvParse, csvText, importColumns } from '../src/lib/csv';

const enc = (s: string) => new TextEncoder().encode(s);

describe('csvParse', () => {
  it('BOM, pemisah titik koma, kutip, baris kosong', () => {
    const p = csvParse(enc('﻿Nama;NIS\r\n"Budi; S";001\r\n\r\n"Ani ""A""";002\n'));
    expect(p.header).toEqual(['Nama', 'NIS']);
    expect(p.rows).toEqual([{ line: 2, cells: ['Budi; S', '001'] }, { line: 4, cells: ['Ani "A"', '002'] }]);
  });
  it('tab dan isi multi-baris', () => {
    const p = csvParse(enc('a\tb\n"x\ny"\tz\nq\tw\n'));
    expect(p.rows[0]).toEqual({ line: 2, cells: ['x\ny', 'z'] });
    expect(p.rows[1].line).toBe(4);
  });
  it('Windows-1252 (Excel lama)', () => {
    const p = csvParse(new Uint8Array([0x4e, 0x61, 0x6d, 0x61, 0x0a, 0x4a, 0x6f, 0x73, 0xe9, 0x0a]));
    expect(p.rows[0].cells[0]).toBe('José');
  });
  it('kutip penetral formula dari ekspor dibuang lagi', () => {
    const p = csvParse(enc("Label\n'=1+1\n"));
    expect(p.rows[0].cells[0]).toBe('=1+1');
  });
  it('file kosong ditolak', () => {
    expect(() => csvParse(enc('\n\n'))).toThrow();
  });
});

describe('csvText', () => {
  it('formula dinetralkan, koma dikutip, BOM', () => {
    expect(csvText(['a', 'b'], [['=SUM(A1)', 'x,y']])).toBe('﻿a,b\r\n\'=SUM(A1),"x,y"\r\n');
  });
});

describe('importColumns', () => {
  it('alias kolom dan kolom wajib', () => {
    const map = importColumns('students', ['NAMA LENGKAP', 'nis', 'Kelas', 'Lain']);
    expect([...map.entries()]).toEqual([[0, 'name'], [1, 'code'], [2, 'grade']]);
    expect(() => importColumns('laptop', ['Brand'])).toThrow(/Label/);
  });
});
