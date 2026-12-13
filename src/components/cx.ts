import { twMerge } from 'tailwind-merge';

/** Joins class names, drops falsy values, and resolves conflicting Tailwind utilities (last one wins). */
export function cx(...parts: Array<string | false | null | undefined>): string {
  return twMerge(parts.filter(Boolean).join(' '));
}
