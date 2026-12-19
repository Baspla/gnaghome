# Reverse proxy session expiry

The frontend recognizes a proxy session denial only when an API response has HTTP status 401 and the JSON body `{"code":"PROXY_SESSION_REQUIRED"}`. Configure the OAuth2 Proxy nginx denial handler to return this response, for example:

```nginx
location @api_unauthorized {
    default_type application/json;
    add_header Cache-Control "no-store" always;
    return 401 '{"code":"PROXY_SESSION_REQUIRED"}';
}
```

This handler must be used for `auth_request` denials on the browser-facing API. Do not assign this code to network failures, upstream errors, or unrelated backend authorization failures. If the API is cross-origin, its CORS configuration must allow the frontend to read the response, including errors. A network failure or unreadable response is not treated as an expired session.

The shared browser API clients recognize this response; the app also checks `/api/v1/users/me` when a hidden tab becomes visible. The sign-in button reloads the current page, so the frontend route must itself be protected by the proxy and configured to redirect unauthenticated navigation to login. Failed writes are not retried automatically.

Verify the effective nginx configuration with `nginx -t`, then check an expired proxy session, an unavailable proxy, an unavailable backend, and a disconnected browser. Only the first should show the session-expired banner. If sessions are refreshed by OAuth2 Proxy, ensure refreshed cookies are forwarded on the relevant protected locations.

If nginx logs `upstream sent too big header`, inspect response header sizes without logging cookie values. Large authentication cookies or other upstream headers may require a larger `proxy_buffer_size` on the affected `proxy_pass` location, for example `proxy_buffer_size 16k;`. Validate the effective configuration with `nginx -t` before reloading nginx. SvelteKit page preload hints are included in the HTML instead of the HTTP `Link` header to keep page response headers smaller.

For an Nginx Proxy Manager configuration with separate `location /` and `location /api` blocks, set `proxy_buffer_size 16k;` in `location /` for frontend page responses. The setting in `location /api` applies only to API requests. The `/oauth2/auth` location has its own proxy settings if its upstream responses also exceed the buffer.
