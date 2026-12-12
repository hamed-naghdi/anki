import { extendRtlSelection, nextChar, nextWordBoundary } from './rtl-selection';

describe('extendRtlSelection', () => {
  let textarea: HTMLTextAreaElement;

  beforeEach(() => {
    textarea = document.createElement('textarea');
    textarea.dir = 'rtl';
    textarea.value = 'سلام دنیا';
    document.body.appendChild(textarea);
    textarea.focus();
  });

  afterEach(() => textarea.remove());

  const press = (key: string, init: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent('keydown', { key, shiftKey: true, cancelable: true, ...init });
    textarea.dispatchEvent(event);
    return extendRtlSelection(event) && event.defaultPrevented;
  };

  it('grows the selection forward in the text on Shift+Left', () => {
    textarea.setSelectionRange(0, 0);
    expect(press('ArrowLeft')).toBe(true);
    expect(press('ArrowLeft')).toBe(true);
    expect([textarea.selectionStart, textarea.selectionEnd]).toEqual([0, 2]);
    expect(textarea.selectionDirection).toBe('forward');
  });

  it('shrinks, then reverses, a selection on Shift+Right', () => {
    textarea.setSelectionRange(2, 3, 'forward');
    press('ArrowRight');
    expect([textarea.selectionStart, textarea.selectionEnd]).toEqual([2, 2]);
    press('ArrowRight');
    expect([textarea.selectionStart, textarea.selectionEnd]).toEqual([1, 2]);
    expect(textarea.selectionDirection).toBe('backward');
  });

  it('selects whole words with Ctrl', () => {
    textarea.setSelectionRange(0, 0);
    press('ArrowLeft', { ctrlKey: true });
    expect([textarea.selectionStart, textarea.selectionEnd]).toEqual([0, 4]);
  });

  it('leaves other keys alone', () => {
    textarea.setSelectionRange(0, 0);
    expect(press('ArrowLeft', { shiftKey: false })).toBe(false);
    expect(press('ArrowUp')).toBe(false);
  });
});

describe('nextChar', () => {
  it('steps over a surrogate pair as one character', () => {
    expect(nextChar('a😀b', 1, true)).toBe(3);
    expect(nextChar('a😀b', 3, false)).toBe(1);
  });

  it('stops at either end', () => {
    expect(nextChar('ab', 2, true)).toBe(2);
    expect(nextChar('ab', 0, false)).toBe(0);
  });
});

describe('nextWordBoundary', () => {
  it('moves past the next word, skipping the space before it', () => {
    expect(nextWordBoundary('سلام دنیا', 4, true)).toBe(9);
    expect(nextWordBoundary('سلام دنیا', 9, false)).toBe(5);
    expect(nextWordBoundary('سلام دنیا', 5, false)).toBe(0);
  });
});
