import { describe, expect, it } from 'vitest';
import { THEMES, isModern, themeAttrs } from '../src/lib/theme';

describe('themeAttrs', () => {
  it('memberi atribut <html> untuk tiap tema', () => {
    expect(themeAttrs('modern')).toEqual({ 'data-theme': 'modern' });
    expect(themeAttrs('compact')).toEqual({ 'data-theme': 'modern', 'data-density': 'compact' });
    expect(themeAttrs('dark')).toEqual({ 'data-theme': 'modern', 'data-bs-theme': 'dark' });
    expect(themeAttrs('auto')).toEqual({ 'data-theme': 'modern', 'data-color': 'auto' });
    expect(themeAttrs('classic')).toEqual({ 'data-theme': 'classic' });
  });
  it('semua tema kecuali Klasik adalah varian Modern', () => {
    expect(Object.keys(THEMES)).toEqual(['modern', 'compact', 'dark', 'auto', 'classic']);
    expect(Object.keys(THEMES).filter(isModern)).toEqual(['modern', 'compact', 'dark', 'auto']);
  });
});
