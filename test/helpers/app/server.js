// Stand-in for SvelteKit's $app/server under `npm test`: the request a route
// module is answering, which a test sets before it calls the route.
let current = null;
export const setRequestEvent = (event) => { current = event; };
export const getRequestEvent = () => current;
