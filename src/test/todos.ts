import type { Todo } from '../types';

export function todo(id: string, extra: Partial<Todo> = {}): Todo {
  return { id, entryDate: '2026-05-26', content: id, completed: false, cancelled: false, position: 0, parentId: null, ...extra };
}

export const child = (id: string, parentId: string, extra: Partial<Todo> = {}) => todo(id, { parentId, ...extra });
