import { treaty } from '@elysiajs/eden';
import type { App } from '../../../backend/src/index';
import { env } from '$env/dynamic/public';

const baseUrl = env.PUBLIC_GNAGHOME_API_URL || 'http://localhost:3000';
const onRequest = (_path: string, options: RequestInit) => {
    options.credentials = 'include';
};

export const api = treaty<App>(baseUrl, { onRequest }).api.v1;

// Birthdays are calendar dates, not instants; keep their YYYY-MM-DD strings intact.
export const profileApi = treaty<App>(baseUrl, { onRequest, parseDate: false }).api.v1.users;

// Stats calendar dates are local dates, not timestamps.
export const statsApi = treaty<App>(baseUrl, { onRequest, parseDate: false }).api.v1.stats;
