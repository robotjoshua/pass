/** What a link to PASS asked to open, if anything. */
export type LinkedStack =
  | { readonly kind: 'none' }
  | { readonly kind: 'file'; readonly file: File }
  | { readonly kind: 'refused'; readonly message: string };

/** The part of PASS's address that names a stack to open, as `?stack=pieces/glow.pass.json`. */
const STACK_PARAMETER = 'stack';

/** What PASS says when the stack a link names cannot be fetched. */
const LOAD_FAILED = 'The linked stack could not be loaded.';

/**
 * Fetch the stack file a link to PASS names, such as the gallery's Open in
 * PASS. It is then taken out of the address, so a reload does not open it
 * again over the work since. Only a stack from PASS's own site is fetched:
 * a link from anywhere else could otherwise put any shader in front of the
 * person who follows it.
 */
export async function fetchLinkedStack(): Promise<LinkedStack> {
  const address = new URL(window.location.href);
  const named = address.searchParams.get(STACK_PARAMETER);
  if (named === null) {
    return { kind: 'none' };
  }
  address.searchParams.delete(STACK_PARAMETER);
  window.history.replaceState(window.history.state, '', address);

  const url = new URL(named, window.location.href);
  if (url.origin !== window.location.origin) {
    return { kind: 'refused', message: 'PASS opens linked stacks only from its own site.' };
  }
  try {
    const response = await fetch(url);
    if (!response.ok) {
      return { kind: 'refused', message: LOAD_FAILED };
    }
    const name = decodeURIComponent(url.pathname.split('/').pop() ?? '');
    return { kind: 'file', file: new File([await response.blob()], name) };
  } catch {
    return { kind: 'refused', message: LOAD_FAILED };
  }
}
