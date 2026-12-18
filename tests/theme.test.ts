import { describe, expect, it } from 'vitest';
import { THEMES, themeAttrs } from '../src/lib/theme';

describe('themeAttrs', () => {
  it('memberi atribut <html> untuk tiap tema', () => {
    expect(themeAttrs('modern')).toEqual({ 'data-theme': 'modern' });
    expect(themeAttrs('compact')).toEqual({ 'data-theme': 'modern', 'data-density': 'compact' });
    expect(themeAttrs('dark')).toEqual({ 'data-theme': 'modern', 'data-bs-theme': 'dark' });
    expect(themeAttrs('auto')).toEqual({ 'data-theme': 'modern', 'data-color': 'auto' });
    expect(themeAttrs('classic')).toEqual({ 'data-theme': 'modern' }); // tema Klasik sudah dihapus (v2.12.0)
  });
  it('daftar tema tanpa Klasik', () => {
    expect(Object.keys(THEMES)).toEqual(['modern', 'compact', 'dark', 'auto']);
  });
});
