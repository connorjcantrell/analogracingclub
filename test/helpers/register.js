// Lets the tests import the site's route modules as SvelteKit would: `npm
// test` loads this first (see package.json). It resolves the `$lib` alias to
// src/lib, and the few `$app` modules the server code touches to stand-ins.
import { register } from 'node:module';

register('./alias.js', import.meta.url);
