export const svgCache = new Map();

export async function loadSvgAsImage(url){
  if (svgCache.has(url)) return svgCache.get(url);

  const res = await fetch(url);
  const text = await res.text();
  const blob = new Blob([text], { type: 'image/svg+xml' });
  const img = new Image();
  const objUrl = URL.createObjectURL(blob);

  await new Promise(resolve => {
    img.onload = resolve;
    img.src = objUrl;
  });

  URL.revokeObjectURL(objUrl);
  svgCache.set(url, img);
  return img;
}
