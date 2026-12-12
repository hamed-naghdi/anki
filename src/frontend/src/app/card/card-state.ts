import type { DictionarySearchResult } from '../core/dictionary/dictionary.models';
import type { ImageWidth } from './card-field';

/**
 * The editor state stashed in each note's hidden `State` field so a card can be reopened in
 * the card editor and edited. It carries the resolved dictionary search *and* the ordered layout of both
 * sides, so re-editing needs no network call and can't drift if a dictionary site changes.
 *
 * Bump CARD_STATE_VERSION when this shape changes incompatibly - older cards then refuse to load
 * for editing (with a message telling the user to re-create them) rather than hydrating wrongly.
 */
export const CARD_STATE_VERSION = 1;

/** One placed field, referenced back to the results tree by its leaf key. */
export interface SerializedEntryField {
  t: 'entry';
  instanceKey: string;
  isCopy: boolean;
  /** The results-tree leaf key this field resolves from (e.g. "longman-0-sense-1-example-2"). */
  key: string;
}

/** A user-authored rich-text block - stored by value, it isn't tied to the results tree. */
export interface SerializedRichField {
  t: 'rich';
  instanceKey: string;
  isCopy: boolean;
  html: string;
  direction: 'rtl' | 'ltr';
  /** Text-to-speech locales - absent on cards saved before TTS existed, and when off. */
  tts?: string[];
}

/** A user-added picture - only its Anki media file name; the bytes are in Anki's media folder. */
export interface SerializedImageField {
  t: 'image';
  instanceKey: string;
  isCopy: boolean;
  fileName: string;
  width: ImageWidth;
  /** Absent when empty. */
  alt?: string;
}

export type SerializedField = SerializedEntryField | SerializedRichField | SerializedImageField;

export interface SerializedGroup {
  key: string;
  fields: SerializedField[];
}

export interface CardState {
  v: number;
  language: string;
  word: string;
  sources: string[];
  search: DictionarySearchResult;
  front: SerializedGroup[];
  back: SerializedGroup[];
}

// Stored base64 so the JSON never has to survive Anki treating the field as HTML.
export function encodeState(state: CardState): string {
  const bytes = new TextEncoder().encode(JSON.stringify(state));
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

export function decodeState(raw: string): CardState {
  const cleaned = raw.replace(/<[^>]*>/g, '').replace(/\s+/g, '');
  const binary = atob(cleaned);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes)) as CardState;
}

/**
 * A note's `State` field, decoded and checked to be one this build can rebuild the card from.
 * Throws a message fit to show the user when it isn't.
 */
export function readState(raw: string): CardState {
  if (!raw.trim()) {
    throw new Error(
      'This card has no saved editor data — it predates card editing, or was edited directly in Anki.',
    );
  }
  let state: CardState;
  try {
    state = decodeState(raw);
  } catch {
    throw new Error('This card’s saved editor data is unreadable.');
  }
  if (state.v !== CARD_STATE_VERSION) {
    throw new Error(
      `This card was saved by a different app version (data v${state.v}, this build expects v${CARD_STATE_VERSION}) — re-create it to edit.`,
    );
  }
  return state;
}
