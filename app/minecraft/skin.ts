/// Whether a skin has a hat layer to draw. Old skins without one have a solid
/// block of color in its place, which the game ignores.
export function hasHat(skin: HTMLImageElement | HTMLCanvasElement) {
  if (skin.height >= 64) return true;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 8;
  const context = canvas.getContext("2d");
  if (!context) return false;
  context.drawImage(skin, 40, 8, 8, 8, 0, 0, 8, 8);
  return context.getImageData(0, 0, 8, 8).data.some((value, i) => i % 4 === 3 && value < 255);
}
