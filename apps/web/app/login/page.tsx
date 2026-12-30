import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { ownerSession } from '../../lib/owner-access.mjs';
import {loginHref, parseRoute, routeHref} from '../../lib/navigation';
import {Lettering, Rat} from '../brand';
import LoginForm from './login-form';

export const dynamic = 'force-dynamic';
export default async function Login({searchParams}: {searchParams: Promise<Record<string,string|string[]|undefined>>}) {
  // Rebuilt from checked parts, so sign-in can only return to a screen here.
  const {route} = parseRoute(await searchParams);
  const session = await ownerSession(await headers());
  if (session.status === 200) redirect(routeHref(route));
  if (session.status !== 401) return <main className="access-shell"><h1>RelicRat is unavailable</h1><p>Check that the address is right and that RelicRat is running and set up, then try again.</p><a href={loginHref(route)}>Try again</a></main>;
  return <main className="access-shell"><a className="brand" href="/"><Rat/><Lettering/></a><h1>Sign in to your collection</h1><p>Enter the owner password.</p><LoginForm destination={routeHref(route)} /><p className="hint">Forgot it? Reset it on the computer that runs RelicRat.</p></main>;
}
