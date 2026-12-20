const lib = new URL('../../src/lib/', import.meta.url).href;
const app = new URL('./app/', import.meta.url).href;

export async function resolve(specifier, context, next) {
  if (specifier.startsWith('$lib/')) return next(lib + specifier.slice('$lib/'.length), context);
  if (specifier.startsWith('$app/')) return next(`${app}${specifier.slice('$app/'.length)}.js`, context);
  return next(specifier, context);
}
