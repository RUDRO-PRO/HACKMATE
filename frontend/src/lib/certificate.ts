export { CERTIFICATE_FIELD_KEYS as ALL_CERTIFICATE_KEYS, CERTIFICATE_FIELD_LABELS } from '@hackmate/shared/constants';

export function loadImageFromBlob(blob: Blob): Promise<{ image: HTMLImageElement; revoke: () => void }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const image = new Image();
    image.onload = () => resolve({ image, revoke: () => URL.revokeObjectURL(url) });
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not decode certificate template image.'));
    };
    image.src = url;
  });
}
