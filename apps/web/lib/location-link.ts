import {isId} from './navigation';

export function locationId(value: string | string[] | undefined): string | undefined {
  return isId(value) ? value : undefined;
}

export function locationLink(id?: string): string {
  return id ? `/?location=${encodeURIComponent(id)}` : '/';
}
