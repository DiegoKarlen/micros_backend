import { saveFile } from './save-file';

describe('saveFile', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('[H-07] keeps the file for a minute after the click, because Safari and Firefox read it later', () => {
    vi.useFakeTimers();
    const released: string[] = [];
    vi.stubGlobal('URL', {
      createObjectURL: () => 'blob:excel',
      revokeObjectURL: (url: string) => released.push(url),
    });
    const clicked: { href: string; name: string }[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push({ href: this.href, name: this.download });
    });

    saveFile(new Blob(['excel']), 'viajes.xlsx');
    expect(clicked).toEqual([{ href: 'blob:excel', name: 'viajes.xlsx' }]);
    vi.advanceTimersByTime(59_999);
    expect(released).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(released).toEqual(['blob:excel']);
  });
});
