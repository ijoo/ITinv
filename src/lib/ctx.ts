// Pelaku perubahan ("dicatat oleh") untuk satu permintaan, diisi route handler lewat runAs().
import { AsyncLocalStorage } from 'node:async_hooks';

const store = new AsyncLocalStorage<string>();

export function runAs<T>(actor: string, fn: () => Promise<T>): Promise<T> {
  return store.run(actor, fn);
}

export function actor(): string {
  return store.getStore() ?? '';
}
