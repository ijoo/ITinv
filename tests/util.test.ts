import { describe, expect, it } from 'vitest';
import { addDays, cleanCode, cleanEmail, cleanYear, daysBetween, fmtDate, gbText, isDate, likeWords, nameCase, specText, tanggalId } from '../src/lib/util';
import { numbered } from '../src/lib/db';
import { ipInCidr } from '../src/lib/auth';

describe('pembersih isian', () => {
  it('nama dirapikan', () => {
    expect(nameCase('budi SANTOSO')).toBe('Budi Santoso');
  });
  it('kode kosong = null, spasi dibuang', () => {
    expect(cleanCode('  ', 30, 'NIP')).toBeNull();
    expect(cleanCode(' LT-001 ', 40, 'Label')).toBe('LT-001');
  });
  it('email', () => {
    expect(cleanEmail(' Guru@Sekolah.SCH.ID ')).toBe('guru@sekolah.sch.id');
    expect(cleanEmail('')).toBeNull();
    expect(() => cleanEmail('bukan email')).toThrow();
  });
  it('tahun', () => {
    expect(cleanYear('2024')).toBe(2024);
    expect(cleanYear('')).toBeNull();
    expect(() => cleanYear('1800')).toThrow();
  });
  it('tanggal', () => {
    expect(isDate('2026-02-29')).toBe(false);
    expect(isDate('2028-02-29')).toBe(true);
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(daysBetween('2026-12-01', '2026-12-16')).toBe(15);
    expect(fmtDate('2026-11-05')).toBe('05/11/2026');
    expect(tanggalId('2026-11-16')).toBe('Senin, 16 November 2026');
  });
  it('teks spesifikasi', () => {
    expect(gbText(1024)).toBe('1 TB');
    expect(specText({ processor: 'i5', ram_gb: 16, storage_gb: 512, year: 2024 })).toBe('i5 · RAM 16 GB · 512 GB · 2024');
  });
});

describe('query', () => {
  it('placeholder ? diberi nomor, kecuali di dalam string', () => {
    expect(numbered("a = ? AND b = '?' AND c = 'it''s ?' AND d = ?")).toBe("a = $1 AND b = '?' AND c = 'it''s ?' AND d = $2");
  });
  it('pencarian per kata, wildcard di-escape', () => {
    const params: unknown[] = [];
    expect(likeWords(['a', 'b'], ' 50% off ', params)).toBe("(a::text ILIKE ? ESCAPE '\\' OR b::text ILIKE ? ESCAPE '\\') AND (a::text ILIKE ? ESCAPE '\\' OR b::text ILIKE ? ESCAPE '\\')");
    expect(params).toEqual(['%50\\%%', '%50\\%%', '%off%', '%off%']);
    expect(likeWords(['a'], '', [])).toBe('1 = 1');
  });
});

describe('IP Cloudflare', () => {
  it('IPv4 dan IPv6', () => {
    expect(ipInCidr('104.16.1.1', '104.16.0.0/13')).toBe(true);
    expect(ipInCidr('104.24.0.1', '104.16.0.0/13')).toBe(false);
    expect(ipInCidr('2606:4700::1', '2606:4700::/32')).toBe(true);
    expect(ipInCidr('2001:db8::1', '2606:4700::/32')).toBe(false);
    expect(ipInCidr('1.2.3.4', '2606:4700::/32')).toBe(false);
  });
});
