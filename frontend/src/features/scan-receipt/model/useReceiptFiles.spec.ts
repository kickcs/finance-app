import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { flushPromises } from '@vue/test-utils';
import { mountComposable } from '@/test/test-utils';
import { useReceiptFiles } from './useReceiptFiles';

/** jsdom не декодирует картинки: кадр считается загруженным сразу. */
class LoadedImage {
  width = 100;
  height = 200;
  onload: (() => void) | null = null;
  set src(_: string) {
    queueMicrotask(() => this.onload?.());
  }
}

const photo = (name: string, size = 10, type = 'image/png') => {
  const file = new File(['x'], name, { type });
  Object.defineProperty(file, 'size', { value: size });
  return file;
};

let wrapper: ReturnType<typeof mountComposable>['wrapper'];

function setup(options: { photosCount?: number; locked?: boolean } = {}) {
  const added: string[] = [];
  const mounted = mountComposable(() =>
    useReceiptFiles({
      photosCount: () => options.photosCount ?? 0,
      locked: () => options.locked ?? false,
      onFile: (file) => added.push(file.name),
    }),
  );
  wrapper = mounted.wrapper;
  const choose = async (...files: File[]) => {
    mounted.result.handleFileChange({ target: { files, value: 'x' } } as unknown as Event);
    await flushPromises();
  };
  return { added, choose, fileError: mounted.result.fileError };
}

function paste(...files: File[]) {
  const event = new Event('paste', { cancelable: true });
  Object.defineProperty(event, 'clipboardData', { value: { files } });
  document.dispatchEvent(event);
  return flushPromises();
}

beforeEach(() => {
  vi.stubGlobal('Image', LoadedImage);
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:frame');
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    drawImage: vi.fn(),
  } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) =>
    done(new Blob(['jpg'], { type: 'image/jpeg' })),
  );
});

afterEach(() => {
  wrapper.unmount();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('useReceiptFiles', () => {
  it('принимает несколько кадров за раз и сохраняет порядок выбора', async () => {
    const { added, choose, fileError } = setup();
    await choose(photo('верх.png'), photo('низ.png'));
    expect(added).toEqual(['верх.jpg', 'низ.jpg']);
    expect(fileError.value).toBeNull();
  });

  it('берёт столько кадров, сколько есть места, и говорит о лимите', async () => {
    const { added, choose, fileError } = setup({ photosCount: 2 });
    await choose(photo('3.png'), photo('4.png'));
    expect(added).toEqual(['3.jpg']);
    expect(fileError.value).toBe('Максимум 3 кадра одного чека');
  });

  it('объясняет, чем не подошёл файл, и берёт годные', async () => {
    const { added, choose, fileError } = setup();
    await choose(photo('чек.pdf', 10, 'application/pdf'), photo('чек.png'));
    expect(added).toEqual(['чек.jpg']);
    expect(fileError.value).toContain('JPG, PNG, HEIC');

    await choose(photo('большой.png', 11 * 1024 * 1024));
    expect(added).toEqual(['чек.jpg']);
    expect(fileError.value).toContain('10 МБ');
  });

  it('принимает картинку из буфера, но не во время распознавания', async () => {
    const open = setup();
    await paste(photo('буфер.png'));
    expect(open.added).toEqual(['буфер.jpg']);
    wrapper.unmount();

    const locked = setup({ locked: true });
    await paste(photo('буфер.png'));
    expect(locked.added).toEqual([]);
  });
});
