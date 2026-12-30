/** Cuánto se espera para soltar el archivo: Safari y Firefox lo leen después del clic. */
const RELEASE_AFTER_MS = 60_000;

/** Guarda un archivo que ya bajó, con ese nombre. */
export function saveFile(content: Blob, name: string) {
  const url = URL.createObjectURL(content);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), RELEASE_AFTER_MS);
}
