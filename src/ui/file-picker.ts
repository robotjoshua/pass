import { el } from './dom';

/**
 * Open the system file picker for one file. `accept` lists the kinds of file
 * to offer, in the form an `<input type="file">` takes, such as `image/*`.
 */
export function chooseFile(accept: string, onFile: (file: File) => void): void {
  choose(accept, false, ([file]) => {
    if (file) {
      onFile(file);
    }
  });
}

/** Open the system file picker for any number of files. */
export function chooseFiles(accept: string, onFiles: (files: readonly File[]) => void): void {
  choose(accept, true, onFiles);
}

function choose(
  accept: string,
  multiple: boolean,
  onFiles: (files: readonly File[]) => void,
): void {
  const picker = el('input', { attrs: { type: 'file', accept } });
  picker.multiple = multiple;
  picker.addEventListener('change', () => {
    const files = [...(picker.files ?? [])];
    if (files.length > 0) {
      onFiles(files);
    }
  });
  picker.click();
}
