import { el } from './dom';

/**
 * Open the system file picker for one file. `accept` lists the kinds of file
 * to offer, in the form an `<input type="file">` takes, such as `image/*`.
 */
export function chooseFile(accept: string, onFile: (file: File) => void): void {
  const picker = el('input', { attrs: { type: 'file', accept } });
  picker.addEventListener('change', () => {
    const file = picker.files?.[0];
    if (file) {
      onFile(file);
    }
  });
  picker.click();
}
