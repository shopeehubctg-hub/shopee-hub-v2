export const packageImageMaxBytes = 2_000_000;
export const packageImageExtensions = { "image/jpeg": "jpg", "image/png": "png" } as const;
export const packageImageAccept = Object.keys(packageImageExtensions).join(",");

type ImageDimensions = { width: number; height: number };

function pngDimensions(bytes: Uint8Array, view: DataView): ImageDimensions | undefined {
  if (bytes.length < 33 || view.getUint32(0) !== 0x89504e47 || view.getUint32(4) !== 0x0d0a1a0a ||
      view.getUint32(8) !== 13 || view.getUint32(12) !== 0x49484452) return;
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

function jpegDimensions(bytes: Uint8Array, view: DataView): ImageDimensions | undefined {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return;
  let offset = 2;
  while (offset + 3 < bytes.length && bytes[offset++] === 0xff) {
    while (bytes[offset] === 0xff) offset++;
    const marker = bytes[offset++];
    if (marker === 0xda || marker === 0xd9 || offset + 2 > bytes.length) return;
    const length = view.getUint16(offset);
    if (length < 2 || offset + length > bytes.length) return;
    const isFrame = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
    if (isFrame) {
      if (length < 11 || !bytes[offset + 7] || length !== 8 + 3 * bytes[offset + 7]) return;
      return { width: view.getUint16(offset + 5), height: view.getUint16(offset + 3) };
    }
    offset += length;
  }
}

export async function packageImageIssue(file: Blob): Promise<string | undefined> {
  if (file.size >= packageImageMaxBytes) return "Each image must be under 2 MB.";
  if (!file.size || !Object.hasOwn(packageImageExtensions, file.type)) return "Choose a JPG or PNG image.";
  const bytes = new Uint8Array(await file.arrayBuffer());
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const dimensions = file.type === "image/png" ? pngDimensions(bytes, view)
    : jpegDimensions(bytes, view);
  if (!dimensions?.width || !dimensions.height) return "The image dimensions could not be read.";
  if (dimensions.width !== dimensions.height) return `Use a square (1:1) image. This image is ${dimensions.width} × ${dimensions.height}.`;
}
