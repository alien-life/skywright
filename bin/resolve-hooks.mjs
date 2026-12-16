// Module-resolution hook for import(): see the note in skywright.mjs. The build names the modules
// it leaves outside the bundle "<package>-<16 hex digits>"; when such a name can't be found,
// resolve the package itself, which is installed as an ordinary dependency.
const ALIAS = /^((?:@[^/]+\/)?[^/]+)-[0-9a-f]{16}(?=\/|$)/;

export async function resolve(specifier, context, nextResolve) {
  try {
    return await nextResolve(specifier, context);
  } catch (err) {
    const real = specifier.replace(ALIAS, "$1");
    if (real === specifier) throw err;
    return nextResolve(real, context);
  }
}
