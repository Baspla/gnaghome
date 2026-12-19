import { treaty } from '@elysiajs/eden';
import type { App } from '../../../backend/src/index';
import { env } from '$env/dynamic/public';

const baseUrl = env.PUBLIC_GNAGHOME_API_URL || 'http://localhost:3000';
const onRequest = (_path: string, options: RequestInit) => {
    options.credentials = 'include';
};

const onResponse = async (response: Response) => {
    if (typeof window === 'undefined' || response.status !== 401) return;
    try {
        const body = await response.json();
        if (body?.code === 'PROXY_SESSION_REQUIRED') {
            window.dispatchEvent(new Event('gnaghome:proxy-session-required'));
        }
    } catch {
        // A non-JSON response is not evidence that the proxy session expired.
    }
};

export const api = treaty<App>(baseUrl, { onRequest, onResponse }).api.v1;

// Birthdays are calendar dates, not instants; keep their YYYY-MM-DD strings intact.
export const profileApi = treaty<App>(baseUrl, { onRequest, onResponse, parseDate: false }).api.v1.users;

// Stats calendar dates are local dates, not timestamps.
export const statsApi = treaty<App>(baseUrl, { onRequest, onResponse, parseDate: false }).api.v1.stats;
