import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { imageMimeType, prepareImage } from '../../card/card-image';
import { AnkiConnect } from '../../core/anki/anki-connect';

/**
 * The pictures one card editor knows about, by media file name. A newly added picture's bytes are
 * held here until the card is saved (so a card that's never saved leaves nothing in Anki); a saved
 * card's pictures are read back out of Anki's media folder so the preview can show them.
 *
 * Provided with the CardEditorStore, so its object URLs are freed when the editor closes.
 */
@Injectable()
export class ImageLibrary {
  private readonly anki = inject(AnkiConnect);

  private readonly blobs = new Map<string, Blob>();
  /** Object URLs to show each picture with - a signal, so the preview updates once one loads. */
  private readonly urls = signal<ReadonlyMap<string, string>>(new Map());
  /** Pictures being read back from Anki, or that couldn't be - never asked for twice. */
  private readonly requested = new Set<string>();

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      for (const url of this.urls().values()) URL.revokeObjectURL(url);
    });
  }

  /** Prepares a picked/pasted/dropped file (see prepareImage) and returns its media file name. */
  async add(file: Blob): Promise<string> {
    const { fileName, blob } = await prepareImage(file);
    this.keep(fileName, blob);
    return fileName;
  }

  /** Where the editor shows a picture from - empty until it's loaded. */
  url(fileName: string): string {
    return this.urls().get(fileName) ?? '';
  }

  /** The bytes to upload to Anki - only for pictures added in this editor, or read back from Anki. */
  blob(fileName: string): Blob | undefined {
    return this.blobs.get(fileName);
  }

  /** Reads back from Anki any of these pictures not already here (a saved card being re-edited). */
  load(fileNames: Iterable<string>): void {
    for (const fileName of fileNames) {
      if (this.blobs.has(fileName) || this.requested.has(fileName)) continue;
      this.requested.add(fileName);
      void this.fetch(fileName);
    }
  }

  private async fetch(fileName: string): Promise<void> {
    try {
      // false when Anki has no such file - the preview then shows the picture as missing.
      const data = await this.anki.invoke<string | false>('retrieveMediaFile', {
        filename: fileName,
      });
      if (data) {
        const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
        this.keep(fileName, new Blob([bytes], { type: imageMimeType(fileName) }));
      }
    } catch {
      // Anki unreachable - the editor reports that on its own; let a later render try again.
      this.requested.delete(fileName);
    }
  }

  private keep(fileName: string, blob: Blob): void {
    if (this.blobs.has(fileName)) return;
    this.blobs.set(fileName, blob);
    this.urls.update((urls) => new Map(urls).set(fileName, URL.createObjectURL(blob)));
  }
}
