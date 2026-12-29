import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { ownerSession } from '../lib/owner-access.mjs';
import {loginHref, parseRoute, routeHref} from '../lib/navigation';
import InventoryClient from './inventory-client';

export const dynamic = 'force-dynamic';
export default async function Home({searchParams}: {searchParams: Promise<Record<string,string|string[]|undefined>>}) {
  const {route, bad} = parseRoute(await searchParams);
  const session = await ownerSession(await headers());
  if (session.status === 401) redirect(loginHref(route));
  if (session.status !== 200) return <main className="access-shell"><h1>RelicRat is unavailable</h1><p>Check that the address is right and that RelicRat is running, then try again.</p><a href={routeHref(route)}>Try again</a></main>;
  return <InventoryClient initial={{route, bad}} />;
}
