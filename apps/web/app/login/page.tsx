import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { ownerSession } from '../../lib/owner-access.mjs';
import {locationId, locationLink} from '../../lib/location-link';
import LoginForm from './login-form';

export const dynamic = 'force-dynamic';
export default async function Login({searchParams}: {searchParams: Promise<{location?:string|string[]}>}) {
  const id = locationId((await searchParams).location);
  const session = await ownerSession(await headers());
  if (session.status === 200) redirect(locationLink(id));
  if (session.status !== 401) return <main className="access-shell"><h1>RelicRat is unavailable</h1><p>Check that the address is right and that RelicRat is running and set up, then try again.</p><a href={id ? `/login?location=${id}` : '/login'}>Try again</a></main>;
  return <main className="access-shell"><a className="brand" href="/">RelicRat</a><h1>Sign in to your collection</h1><p>Enter the owner password.</p><LoginForm destination={locationLink(id)} /><p className="hint">Forgot it? Reset it on the computer that runs RelicRat.</p></main>;
}
