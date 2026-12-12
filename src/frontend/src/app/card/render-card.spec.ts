import { makeSearch } from '../../testing/dictionary-fixtures';
import { buildResultTrees, collectFields } from '../features/card-editor/results-tree';
import { signal } from '@angular/core';
import type { CardLayout, ImageField, ImageWidth, PlacedField } from './card-field';
import { renderCardSide, renderField } from './render-card';

const fields = collectFields(buildResultTrees(makeSearch).values());
const place = (key: string): PlacedField => ({
  instanceKey: key,
  field: fields.get(key)!,
  isCopy: false,
});

describe('renderCardSide', () => {
  it('renders nothing for an empty side', () => {
    expect(renderCardSide([])).toBe('');
  });

  it('indents an example under its own collocation header, without repeating the phrase', () => {
    const layout: CardLayout = [
      {
        key: 'g',
        fields: [
          place('Longman-0-sense-0-example-2-header'),
          place('Longman-0-sense-0-example-2-0'),
        ],
      },
    ];
    const html = renderCardSide(layout);
    expect(html).toContain('<span class="pd-example-phrase">make a hole</span>');
    expect(html).toContain('<span class="pd-example-note">damage it</span>');
    expect(html).toContain('class="pd-example pd-example-nested"');
    expect(html).not.toContain('pd-example-pattern');
    expect(html).toContain('<span class="pd-group-number">1</span>');
  });

  it('puts each pronunciation on a line of its own, after the inline head items', () => {
    const keyOf = (kind: string) => [...fields].find(([, field]) => field.kind === kind)![0];
    const html = renderCardSide([
      {
        key: 'g',
        fields: [
          place(keyOf('headword')),
          place(keyOf('pronunciation-british')),
          place(keyOf('pronunciation-american')),
        ],
      },
    ]);
    expect(html).toContain('<span class="pd-inline-item"><h2 class="pd-headword">');
    expect(
      html.match(/class="pd-inline-item pd-inline-item-line"><span class="pd-pronunciation">/g),
    ).toHaveLength(2);
  });

  it('shows only the sentence for a nested example placed without its header', () => {
    const html = renderCardSide([{ key: 'g', fields: [place('Longman-0-sense-0-example-1-0')] }]);
    expect(html).not.toContain('make somebody something');
    expect(html).not.toContain('pd-example-pattern');
    expect(html).not.toContain('pd-example-nested');
  });

  it('renders a collocation with its region, variant and gloss, examples nested under it', () => {
    const html = renderCardSide([
      {
        key: 'g',
        fields: [
          place('Longman-0-collocation-0-0-0'),
          place('Longman-0-collocation-0-0-0-example-1'),
        ],
      },
    ]);
    expect(html).toContain('<span class="pd-example-phrase">book an appointment</span>');
    expect(html).toContain('<span class="pd-badge pd-badge-geo">British English</span>');
    expect(html).toContain(
      '<span class="pd-collocation-variant">, <span class="pd-example-phrase">schedule an appointment</span><span class="pd-badge pd-badge-geo">American English</span></span>',
    );
    expect(html).toContain('<span class="pd-example-note">(=make an appointment)</span>');
    expect(html).toContain('class="pd-example pd-example-nested"');
    expect(html).toContain('I’ve scheduled it for 9.30.');
    expect(html).not.toContain('pd-example-pattern');
  });

  it('shows an "also" variant in brackets', () => {
    const html = renderCardSide([{ key: 'g', fields: [place('Longman-0-collocation-0-0-1')] }]);
    expect(html).toContain(
      '(<span class="pd-collocation-linkword">also</span> <span class="pd-example-phrase">an appointment at the doctor’s</span>)',
    );
  });

  it('shows only the sentence for a collocation example placed without its collocation', () => {
    const html = renderCardSide([
      { key: 'g', fields: [place('Longman-0-collocation-0-0-0-example-0')] },
    ]);
    expect(html).not.toContain('book an appointment');
    expect(html).not.toContain('pd-example-pattern');
    expect(html).not.toContain('pd-example-nested');
  });

  it('escapes dictionary text but keeps user-authored rich text raw', () => {
    const entry = fields.get('Longman-0-headword')!;
    const tricky = { ...entry, entry: { ...entry.entry, headword: '<b>"x"</b>' } };
    expect(renderField(tricky)).toBe(
      '<span class="pd-text">&lt;b&gt;&quot;x&quot;&lt;/b&gt;</span>',
    );
  });

  describe('a user-added picture', () => {
    const image = (width: ImageWidth, alt = ''): ImageField => ({
      kind: 'image',
      fileName: 'pd-img-0123.webp',
      width: signal(width),
      alt: signal(alt),
    });

    it('names its Anki media file, at the chosen width', () => {
      expect(renderField(image({ mode: 'original' }, 'a "cat"'))).toBe(
        '<div class="pd-image"><img src="pd-img-0123.webp" alt="a &quot;cat&quot;" /></div>',
      );
      expect(renderField(image({ mode: 'full' }))).toContain('style="width:100%"');
      expect(renderField(image({ mode: 'percent', percent: 35 }))).toContain('style="width:35%"');
      expect(renderField(image({ mode: 'percent', percent: 900 }))).toContain('style="width:100%"');
    });

    it('loads from wherever the preview says', () => {
      const html = renderField(image({ mode: 'full' }), {
        imageSource: (name) => `blob:http://localhost/${name}`,
      });
      expect(html).toContain('src="blob:http://localhost/pd-img-0123.webp"');
    });

    it('takes a line of its own in its group', () => {
      const layout: CardLayout = [
        {
          key: 'g',
          fields: [{ instanceKey: 'image-0', field: image({ mode: 'full' }), isCopy: false }],
        },
      ];
      expect(renderCardSide(layout)).toContain(
        '<div class="pd-group-stacked"><div><div class="pd-image">',
      );
    });
  });
});
