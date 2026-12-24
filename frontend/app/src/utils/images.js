export const MAXIMUM_POST_IMAGE_BYTES = 10 * 1024 * 1024;
export const IMAGE_ACCEPT = 'image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp';
const ALLOWED = new Set(['image/jpeg', 'image/png', 'image/webp']);

export function postImageError(file) {
  if (!ALLOWED.has(file.type)) return 'Alege o imagine JPG, PNG sau WebP.';
  if (file.size > MAXIMUM_POST_IMAGE_BYTES) return 'Imaginea depășește limita de 10 MB.';
  return '';
}
