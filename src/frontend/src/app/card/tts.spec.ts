import { signal } from '@angular/core';
import type { CardLayout, TextDirection } from './card-field';
import { renderCardSide } from './render-card';
import { spokenText, ttsClip, ttsClips, ttsUrl, voicesFor } from './tts';

const block = (html: string, tts: string[], direction: TextDirection = 'ltr'): CardLayout => [
  {
    key: 'g',
    fields: [
      {
        instanceKey: 'richtext-0',
        isCopy: false,
        field: { kind: 'richText', html: signal(html), direction, tts: signal(tts) },
      },
    ],
  },
];

describe('tts', () => {
  it('offers US and UK for English, the default voice elsewhere, nothing for unknown languages', () => {
    expect(voicesFor('en').map((voice) => voice.locale)).toEqual(['en-US', 'en-GB']);
    expect(voicesFor('de').map((voice) => voice.locale)).toEqual(['de-DE']);
    expect(voicesFor('xx')).toEqual([]);
  });

  it('speaks the text of the HTML, without tags or entities', () => {
    expect(spokenText('<b>Here</b>&nbsp;you&#39;re <i>&amp;</i><br>done')).toBe(
      "Here you're & done",
    );
  });

  it('names a clip by locale and text, stably', () => {
    const clip = ttsClip('en-GB', 'Here you are');
    expect(clip.fileName).toMatch(/^pd-tts-en-gb-[0-9a-f]{16}\.mp3$/);
    expect(ttsClip('en-GB', 'Here you are').fileName).toBe(clip.fileName);
    expect(ttsClip('en-US', 'Here you are').fileName).not.toBe(clip.fileName);
    expect(ttsClip('en-GB', 'Here you go').fileName).not.toBe(clip.fileName);
  });

  it('lists a clip per voice switched on, skipping empty blocks', () => {
    expect(ttsClips(block('Hi', ['en-US', 'en-GB'])).map((clip) => clip.locale)).toEqual([
      'en-US',
      'en-GB',
    ]);
    expect(ttsClips(block('  <br> ', ['en-US']))).toEqual([]);
    expect(ttsClips(block('Hi', []))).toEqual([]);
  });

  it('renders a play button per voice, pointing at the Anki media file', () => {
    const html = renderCardSide(block('Hi', ['en-US', 'en-GB']));
    expect(html).toContain(`<audio src="${ttsClip('en-US', 'Hi').fileName}" preload="none">`);
    expect(html).toContain(`<audio src="${ttsClip('en-GB', 'Hi').fileName}" preload="none">`);
    expect(html.match(/pd-tts-btn/g)).toHaveLength(2);
  });

  it('points the preview at the backend instead, escaped for the attribute', () => {
    const html = renderCardSide(block('A & B', ['en-US']), { ttsSource: ttsUrl });
    expect(html).toContain('<audio src="/api/tts?locale=en-US&amp;text=A+%26+B" preload="none">');
  });

  it('renders no speech when off, empty, or right-to-left', () => {
    expect(renderCardSide(block('Hi', []))).not.toContain('pd-tts');
    expect(renderCardSide(block('', ['en-US']))).not.toContain('pd-tts');
    expect(renderCardSide(block('سلام', ['en-US'], 'rtl'))).not.toContain('pd-tts');
  });
});
