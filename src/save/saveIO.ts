/**
 * saveIO: the two places a save file meets the browser. DOM only; no network, no server, no
 * `localStorage`: a save is a file the player keeps.
 */

/** Hand the text to the browser as a download. */
export function download(text: string, name: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  // The click has started the download by now; the URL can go on the next turn of the loop.
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/** Ask for one `.json` file and read it. Resolves null when the picker is dismissed. */
export function pickFile(): Promise<string | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json,.json';
    input.style.display = 'none';
    let done = false;
    const finish = (text: string | null): void => {
      if (done) return;
      done = true;
      input.remove();
      resolve(text);
    };
    input.addEventListener('change', () => {
      const f = input.files?.[0];
      if (!f) finish(null);
      else f.text().then(finish, () => finish(null));
    });
    input.addEventListener('cancel', () => finish(null));
    document.body.appendChild(input);
    input.click();
  });
}
