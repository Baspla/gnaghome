import type { Handle, HandleServerError } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import { getConfiguredLevel } from '$lib/logger';
import { fetchCurrentUserAdminStatus } from '$lib/server/admin-status';

type SessionResponse = {
	session?: App.Locals['session'];
	user?: App.Locals['user'];
};

export const handle: Handle = async ({ event, resolve }) => {
	const backendBaseUrl = env.GNAGHOME_API_URL_INTERNAL ?? 'http://localhost:3000';
	const sessionEndpoint = `${backendBaseUrl}/betterauth/auth/get-session`;

	event.locals.session = null;
	event.locals.user = null;

	try {
		const response = await event.fetch(sessionEndpoint, {
			headers: {
				cookie: event.request.headers.get('cookie') ?? '',
			},
		});

		if (response.ok) {
			const session = (await response.json()) as SessionResponse | null;
			if (session?.session && session.user) {
				event.locals.session = session.session;
				const apiBaseUrl = env.GNAGHOME_API_URL_INTERNAL ?? 'http://localhost:3000/api';
				const isAdmin = await fetchCurrentUserAdminStatus(
					event.fetch,
					apiBaseUrl,
					event.request.headers.get('cookie') ?? '',
					session.user.id,
				);
				event.locals.user = { ...session.user, isAdmin };
			}
		}
	} catch (error) {
		// Session population failure is not critical — the app handles missing sessions
	}

	const response = await resolve(event);
	// SvelteKit also emits these preload links in the HTML. Keeping the HTTP
	// header can exceed a reverse proxy's response-header buffer on large pages.
	if (response.headers.has('x-sveltekit-page')) response.headers.delete('link');
	return response;
};

/** Global server-side error handler — logs to stdout */
export const handleError: HandleServerError = ({ error, event, status }) => {
	// dont log 4xx errors, they are expected to happen sometimes
	if (status >= 400 && status < 500) {
		return {
			message: `An unexpected ${status} error occurred`,
		};
	}
	console.error(`[server-error] ${event.request.method} ${event.url.pathname}`, error);
	return {
		message: 'An unexpected error occurred',
	};
};

if (getConfiguredLevel() === "debug") {
	console.log("[ssr-fetch] logger active");
	const originalFetch = globalThis.fetch;

	globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
		const ssr = (typeof window === 'undefined');
		const prefix = ssr ? '[ssr-fetch]' : '[client-fetch]';
		if (input instanceof URL) {
			console.log(`${prefix} URL ${init?.method ?? 'GET'} ${input.toString()}`);
		} else if (input instanceof Request) {
			console.log(`${prefix} Request ${input.method} ${input.url}`);
		} else {
			console.log(`${prefix} Unknown input type: ${typeof input}`);
		}
		return originalFetch(input, init);
	}
}
