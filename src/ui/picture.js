/* Takes a picture of the page as it looks now, so the chest can pull it in.
   Browsers can draw an SVG image that holds a page, as long as it brings its own styles and
   fonts along. */

const MAX_SCALE = 2;
const LATIN = /U\+0000-00FF/i;

/** Fonts for an image can't come from the network, so they go inside the styles. */
export async function fontsWithin(css, load) {
  const faces = css.match(/@font-face\s*{[^}]*}/g) ?? [];
  const wanted = faces.filter((face) => LATIN.test(face));
  const files = new Map();
  for (const face of wanted) {
    const url = face.match(/url\(([^)]+)\)/)?.[1];
    if (url && !files.has(url)) files.set(url, load(url));
  }
  const parts = await Promise.all(
    wanted.map(async (face) => {
      const url = face.match(/url\(([^)]+)\)/)?.[1];
      return url ? face.replace(url, await files.get(url)) : '';
    }),
  );
  return parts.join('\n');
}

function readAsDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

const asDataUrl = async (url) => readAsDataUrl(await (await fetch(url)).blob());

let fonts;
/** Gets the fonts ready ahead of time. The browser already has them, so this is quick. */
export function prepareFonts() {
  fonts ??= (async () => {
    const link = document.querySelector('link[href^="https://fonts.googleapis.com/css"]');
    return fontsWithin(await (await fetch(link.href)).text(), asDataUrl);
  })().catch(() => '');
  return fonts;
}

const pageStyles = () =>
  [...document.styleSheets]
    .filter(({ href }) => href?.startsWith(window.location.origin))
    .flatMap(({ cssRules }) => [...cssRules].map(({ cssText }) => cssText))
    .join('\n');

/**
 * A copy of what's on the screen, without the parts below it.
 *
 * @param {(copy: HTMLElement) => void} change Makes it look different from the page itself.
 */
function copyOfPage(change) {
  const main = document.querySelector('main');
  const copy = main.cloneNode(true);
  const isBelow = [...main.children].map(
    (section) => section.getBoundingClientRect().top > window.innerHeight,
  );
  [...copy.children].filter((_, index) => isBelow[index]).forEach((section) => section.remove());
  // A copy leaves out what was typed or dragged.
  const boxes = main.querySelectorAll('input');
  copy.querySelectorAll('input').forEach((box, index) => {
    box.setAttribute('value', boxes[index].value);
  });
  change(copy);
  copy.style.marginTop = `${-window.scrollY}px`;
  return new XMLSerializer().serializeToString(copy);
}

function pageAsSvg(fontStyles, { width, height }, change) {
  const theme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  const styles = `${fontStyles}\n${pageStyles()}`.replaceAll(']]>', '');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" data-theme="${theme}">
    <foreignObject width="100%" height="100%">
      <body xmlns="http://www.w3.org/1999/xhtml">
        <style><![CDATA[${styles}]]></style>${copyOfPage(change)}
      </body>
    </foreignObject>
  </svg>`;
}

/**
 * Takes the picture. It's slow enough for a phone to notice, so do it while nothing is moving.
 * Throws if the browser can't.
 *
 * @param {(copy: HTMLElement) => void} change
 * @returns {Promise<HTMLCanvasElement>}
 */
export async function drawPicture(change) {
  const size = { width: window.innerWidth, height: window.innerHeight };
  const svg = pageAsSvg(await prepareFonts(), size, change);
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await image.decode();
  const scale = Math.min(MAX_SCALE, window.devicePixelRatio || 1);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(size.width * scale);
  canvas.height = Math.round(size.height * scale);
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas;
}
