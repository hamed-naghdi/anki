import { imageFileNames, imageMimeType, prepareImage } from './card-image';

describe('card images', () => {
  it('names a picture by its content, so the same bytes give the same file', async () => {
    // jsdom's Blob has no arrayBuffer() - browsers' does.
    const gif = (bytes: number[]) =>
      Object.assign(new Blob([new Uint8Array(bytes)], { type: 'image/gif' }), {
        arrayBuffer: async () => new Uint8Array(bytes).buffer,
      });
    const first = await prepareImage(gif([71, 73, 70, 1]));
    expect(first.fileName).toMatch(/^pd-img-[0-9a-f]{16}\.gif$/);
    expect((await prepareImage(gif([71, 73, 70, 1]))).fileName).toBe(first.fileName);
    expect((await prepareImage(gif([71, 73, 70, 2]))).fileName).not.toBe(first.fileName);
  });

  it('refuses a file that is not a picture', async () => {
    await expect(prepareImage(new Blob(['hi'], { type: 'text/plain' }))).rejects.toThrow(
      'isn’t a picture',
    );
  });

  it('knows a stored picture’s type from its name', () => {
    expect(imageMimeType('pd-img-1.webp')).toBe('image/webp');
    expect(imageMimeType('pd-img-1.JPG')).toBe('image/jpeg');
  });

  it('lists the pictures a side shows', () => {
    expect(imageFileNames([])).toEqual([]);
  });
});
