export const fullName = (person: { firstName: string; lastName: string }) => `${person.firstName} ${person.lastName}`;

/** «5/3/2027» */
export const shortDate = (iso: string) => new Date(iso).toLocaleDateString('es-UY');

const list = new Intl.ListFormat('es', { type: 'conjunction' });

/** «lunes, martes y jueves» */
export const enumerate = (words: string[]) => list.format(words);

/**
 * El link que abre WhatsApp con el mensaje escrito. Va directo a la persona si el celular tiene el
 * código del país; si no, WhatsApp pregunta a quién mandarlo: adivinar el país puede mandarlo a otro.
 */
export function whatsappLink(text: string, phone: string) {
  const to = phone.trim().startsWith('+') ? phone.replace(/\D/g, '') : '';
  return `https://wa.me/${to}?text=${encodeURIComponent(text)}`;
}
