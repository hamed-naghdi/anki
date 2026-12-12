/**
 * Shift+Left/Right in a right-to-left textarea, extending the selection the way the arrow points.
 *
 * Firefox moves the caret visually but, by default (bidi.edit.caret_movement_style = 2, "hybrid"),
 * extends a selection logically - so in RTL text Shift+Left grows the selection to the right. Here
 * the left arrow always means "forward in the text" (leftwards on screen) and the right arrow
 * "backward", with Ctrl doing the same by whole words. Returns whether it handled the key, having
 * prevented the browser's own handling.
 */
export function extendRtlSelection(event: KeyboardEvent): boolean {
  const { key, shiftKey, ctrlKey, altKey, metaKey } = event;
  if (!shiftKey || altKey || metaKey || (key !== 'ArrowLeft' && key !== 'ArrowRight')) {
    return false;
  }
  const textarea = event.target;
  if (!(textarea instanceof HTMLTextAreaElement)) return false;

  const { selectionStart: start, selectionEnd: end, selectionDirection, value } = textarea;
  const backward = selectionDirection === 'backward';
  const anchor = backward ? end : start;
  const focus = backward ? start : end;

  const forward = key === 'ArrowLeft';
  const next = ctrlKey ? nextWordBoundary(value, focus, forward) : nextChar(value, focus, forward);

  event.preventDefault();
  textarea.setSelectionRange(
    Math.min(anchor, next),
    Math.max(anchor, next),
    next < anchor ? 'backward' : 'forward',
  );
  return true;
}

/** The offset one character on from `at`, stepping over a surrogate pair as one character. */
export function nextChar(text: string, at: number, forward: boolean): number {
  if (forward) {
    if (at >= text.length) return text.length;
    const code = text.charCodeAt(at);
    return code >= 0xd800 && code <= 0xdbff && at + 2 <= text.length ? at + 2 : at + 1;
  }
  if (at <= 0) return 0;
  const code = text.charCodeAt(at - 1);
  return code >= 0xdc00 && code <= 0xdfff && at >= 2 ? at - 2 : at - 1;
}

const wordChar = /[\p{L}\p{M}\p{N}_‌‍]/u;

/** The offset past the next word from `at` (forward), or at the start of the previous one. */
export function nextWordBoundary(text: string, at: number, forward: boolean): number {
  const isWord = (i: number) => wordChar.test(text[i] ?? '');
  let i = at;
  if (forward) {
    while (i < text.length && !isWord(i)) i++;
    while (i < text.length && isWord(i)) i++;
  } else {
    while (i > 0 && !isWord(i - 1)) i--;
    while (i > 0 && isWord(i - 1)) i--;
  }
  return i;
}
