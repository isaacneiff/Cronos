import { isAllowedImageHost } from './validation';

export const MAX_CUSTOM_COVER_LENGTH = 58000;

/**
 * Resizes and compresses a user-selected image file to a square JPEG data URL
 * small enough for Firestore and localStorage persistence.
 */
export async function compressPlaylistCover(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Escolha um arquivo de imagem (JPG, PNG ou WebP).');
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Não foi possível ler a imagem selecionada.'));
    };
    reader.onerror = () => reject(new Error('Erro ao ler o arquivo de imagem.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Formato de imagem inválido ou não suportado.'));
    el.src = dataUrl;
  });

  const attempts: Array<{ size: number; quality: number }> = [
    { size: 280, quality: 0.8 },
    { size: 240, quality: 0.72 },
    { size: 200, quality: 0.65 },
    { size: 160, quality: 0.58 },
  ];

  const srcSide = Math.min(img.naturalWidth || img.width, img.naturalHeight || img.height);
  const sx = Math.max(0, ((img.naturalWidth || img.width) - srcSide) / 2);
  const sy = Math.max(0, ((img.naturalHeight || img.height) - srcSide) / 2);

  for (const { size, quality } of attempts) {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Não foi possível processar a imagem neste navegador.');
    }
    ctx.fillStyle = '#13151A';
    ctx.fillRect(0, 0, size, size);
    ctx.drawImage(img, sx, sy, srcSide, srcSide, 0, 0, size, size);
    const compressed = canvas.toDataURL('image/jpeg', quality);
    if (compressed.length <= MAX_CUSTOM_COVER_LENGTH) {
      return compressed;
    }
  }

  throw new Error('Imagem muito grande. Escolha uma foto mais leve.');
}

export function isValidCustomCover(value: string): boolean {
  const clean = value.trim();
  if (!clean) return true;
  if (clean.length > 60000) return false;
  if (/^https:\/\//.test(clean)) {
    try {
      const parsed = new URL(clean);
      return parsed.protocol === 'https:' && isAllowedImageHost(parsed.hostname);
    } catch {
      return false;
    }
  }
  return /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(clean);
}
