let activeItem, frontPhoto;
const canvas = document.querySelector('#model');
const stage = canvas.parentElement;
const fallback = document.querySelector('#fallback');
const gl = canvas.getContext('webgl', { alpha: true, antialias: true, premultipliedAlpha: false });
const still = matchMedia('(prefers-reduced-motion: reduce)');

const minimalFx = new URLSearchParams(location.search).get('fx') === 'minimal';
export const STAGE_FX = {
  pedestal: true,
  orbitalArc: true,
  idleBreath: !minimalFx,
  runwayReveal: !minimalFx,
};
if (minimalFx) stage.dataset.fx = 'minimal';

let base = 0, drag = null, hoveringStage = false;
let renderer, angle = 0, pitch = 0, target = 0, tilt = 0, version = 0;
let rafId = 0, floatY = 0, revealTimer = 0, hasShownInitial = false;
let spotX = 0, spotY = -0.15, spotTargetX = 0, spotTargetY = -0.15, spotActive = 0;
let macroMode = false, freeHover = false;
let userZoom = 1, targetZoom = 1, zoomArmed = false, pinch = null, pointerStart = null;

const isAccessoryItem = item => item?.[2] === 'Accessories';
const imageCache = new Map();
const formCache = new Map();

function formUrls(item) {
  const id = item[0];
  if (isAccessoryItem(item)) {
    return ['assets/' + id + '-form.webp', 'assets/' + id + '-reverse.webp'];
  }
  return ['assets/models/' + id + '/01_front.webp', 'assets/models/' + id + '/03_back.webp'];
}

// Calibrated to each piece's front mesh image (outfits use new 01_front.webp; accessories use original acc*-form.webp).
const features = {
  modern8: [['Branch embroidery', .48, .21], ['Cape sleeve', .22, .35], ['Pleated trousers', .55, .58]],
  modern1: [['High neckline', .50, .10], ['Satin balloon sleeve', .28, .44], ['Wide trousers', .48, .66]],
  modern4: [['Bodice embroidery', .50, .20], ['Sheer cape drape', .75, .44], ['Split overskirt', .70, .70]],
  modern5: [['Stand collar', .50, .11], ['Tonal brocade', .56, .42], ['Sleeve cuff', .18, .77]],
  modern6: [['Geometric motif', .50, .18], ['Pleated panel', .67, .60], ['Cuffed sleeve', .25, .44]],
  modern7: [['Gold scrollwork', .55, .22], ['Silk balloon sleeve', .28, .35], ['Sheer cape trail', .18, .68]],
  modern9: [['Shoulder floral', .38, .16], ['Beaded placket', .50, .20], ['Cape drape', .75, .55]],
  classic1: [['Gold floral embroidery', .54, .36], ['Pointed collar', .50, .11], ['Sleeve cuff', .19, .72]],
  classic2: [['Shoulder floral', .34, .18], ['Side border motif', .36, .72], ['Button placket', .50, .38]],
  classic3: [['Twin laced panel', .41, .34], ['Mandarin collar', .50, .11], ['Cuffed sleeve', .21, .73]],
  classic4: [['Tonal pipings', .51, .28], ['Embroidered bib', .57, .38], ['Piped cuff', .19, .73]],
  classic5: [['Black plume motif', .50, .64], ['Upper plume', .64, .21], ['Piped collar', .50, .10]],
  formal1: [['Crystal lapel trim', .42, .45], ['Studded shoulder', .29, .26], ['Tailored cuff', .24, .78]],
  formal2: [['Crystal fringe lapel', .42, .26], ['Branch appliques', .59, .38], ['Sheer cape hem', .26, .80]],
  formal4: [['Green wave sequins', .27, .23], ['Diamond trellis', .54, .56], ['Embellished lapel', .42, .29]],
  formal5: [['Gold braid rays', .63, .38], ['Diamond clusters', .56, .58], ['Diagonal trim', .35, .44]],
  creative1: [['Crystal chevron top', .44, .23], ['Diamond patchwork', .53, .62], ['Studded shoulder', .34, .16]],
  creative2: [['Sculpted torso', .50, .36], ['Open coat lapel', .31, .38], ['Side sleeve', .22, .52]],
  acc1: [['Laurel leaf veining', .37, .56], ['Double-row stem', .56, .62], ['Curved headband', .72, .36]],
  acc2: [['Honeycomb scale relief', .23, .52], ['Beaded cuff border', .61, .25], ['Open-back interior', .50, .63]],
  acc3: [['Textured filigree plate', .16, .62], ['Hinged knuckle joint', .42, .30], ['Amber cabochon tip', .87, .76]],
  acc4: [['Matte onyx stud', .86, .31], ['Twisted outer hoop', .28, .088], ['Beaded inner ring', .309, .458]],
  acc5: [['Gold floral lacework', .58, .39], ['Pierced lattice ribs', .28, .66], ['Carved guard stick', .74, .88]],
  acc6: [['Brushed pewter texture', .72, .52], ['Sculpted drop curve', .28, .72], ['Matching square stud', .62, .18]],
  acc7: [['High-polish dome', .32, .70], ['Curved contour', .68, .38], ['Clip-on clasp', .35, .44]],
  acc8: [['Botanical scrollwork', .23, .42], ['Scalloped cuff rim', .34, .61], ['Interior relief', .68, .34]],
};

const pins = document.querySelector('#feature-pins');
const options = document.querySelector('#detail-options');
const loupe = document.querySelector('#fabric-loupe');
const magnify = document.querySelector('#magnify');
const reverseBtn = document.querySelector('#reverse');
const zoomPill = document.querySelector('#stage-zoom-pill');
const zoomLabel = document.querySelector('#stage-zoom-label');
const zoomResetBtn = document.querySelector('#stage-zoom-reset');
const orbitDot = document.querySelector('#stage-orbit-arc .orbit-dot');
let marks = [], pinned = null, inspected = null;

function showLoupeAt(u, v, label, { followPx = null } = {}) {
  if (!frontPhoto?.naturalWidth) return;
  const size = 148;
  const aspect = frontPhoto.naturalWidth / frontPhoto.naturalHeight || 0.7;
  const width = size * 5.2;
  const height = width / aspect;
  const swatch = loupe.firstElementChild;
  swatch.style.backgroundImage = 'url("' + frontPhoto.src + '")';
  swatch.style.backgroundSize = width + 'px ' + height + 'px';
  swatch.style.backgroundPosition = (size / 2 - u * width) + 'px ' + (size / 2 - v * height) + 'px';
  loupe.lastElementChild.textContent = label;
  loupe.hidden = false;

  if (followPx) {
    loupe.classList.add('free-follow');
    loupe.classList.remove('opposite');
    const pad = 12;
    const sw = stage.clientWidth, sh = stage.clientHeight;
    let lx = followPx.x + 26;
    if (lx + size + pad > sw) lx = followPx.x - size - 26;
    lx = Math.max(pad, Math.min(sw - size - pad, lx));
    let ly = followPx.y - size / 2;
    ly = Math.max(pad, Math.min(sh - size - 36, ly));
    loupe.style.left = lx.toFixed(0) + 'px';
    loupe.style.top = ly.toFixed(0) + 'px';
    loupe.style.right = 'auto';
  } else {
    loupe.classList.remove('free-follow');
    loupe.style.left = '';
    loupe.style.top = '';
    loupe.style.right = '';
    loupe.classList.toggle('opposite', u > 0.55);
  }
}

function inspect(mark) {
  if (inspected !== mark) {
    if (mark && !still.matches) {
      loupe.firstElementChild.animate(
        [{ transform: 'scale(.92)', filter: 'brightness(.86)' }, { transform: 'scale(1)', filter: 'brightness(1)' }],
        { duration: 220, easing: 'ease-out' }
      );
    }
    inspected = mark;
  }
  for (const feature of marks) {
    feature.pin.classList.toggle('examined', feature === mark);
    for (const button of [feature.pin, feature.option]) {
      button.setAttribute('aria-pressed', String(feature === pinned));
    }
  }
  magnify.setAttribute('aria-pressed', String(macroMode || Boolean(pinned)));
  stage.classList.toggle('macro-active', macroMode);
  if (!mark) {
    if (!freeHover) loupe.hidden = true;
    return;
  }
  const [label, u, v] = mark.data;
  spotTargetX = (u - 0.5) * 1.4;
  spotTargetY = (0.5 - v) * 1.4;
  showLoupeAt(u, v, label);
}

function toggleDetail(mark) {
  pinned = pinned === mark ? null : mark;
  if (pinned) {
    macroMode = false;
    freeHover = false;
    if (Math.cos(base) < 0) turn(Math.round(base / (Math.PI * 2)) * Math.PI * 2);
  }
  inspect(pinned);
}

function preparePins(item) {
  pins.replaceChildren();
  options.replaceChildren();
  marks = (features[item[0]] || []).map((data, idx) => {
    const pin = document.createElement('button');
    const option = document.createElement('button');
    const mark = { data, pin, option };
    for (const button of [pin, option]) {
      button.type = 'button';
      button.onpointerenter = e => { if (e.pointerType === 'mouse' && !macroMode) inspect(mark); };
      button.onpointerleave = () => { if (!macroMode) inspect(pinned); };
      button.onfocus = () => inspect(mark);
      button.onblur = () => inspect(pinned);
      button.onclick = () => toggleDetail(mark);
    }
    pin.className = 'fabric-pin';
    pin.style.setProperty('--pin-i', String(idx));
    pin.setAttribute('aria-label', 'Inspect ' + data[0]);
    option.textContent = data[0];
    pins.append(pin);
    options.append(option);
    return mark;
  });
  pinned = null;
  macroMode = false;
  freeHover = false;
  inspect(null);
}

function positionPins(aspect, depthAt) {
  const w = stage.clientWidth, h = stage.clientHeight;
  pins.hidden = Math.cos(angle) < 0.72 || !frontPhoto?.naturalWidth || macroMode;
  if (pins.hidden) return;
  const zoom = Math.min(0.88, 0.88 * w / h / aspect) * userZoom;
  for (const mark of marks) {
    const [, u, v] = mark.data;
    const x = (u * 2 - 1) * aspect, y = 1 - 2 * v, z = depthAt(u, v);
    const rx = x * Math.cos(angle) + z * Math.sin(angle);
    const rz = z * Math.cos(angle) - x * Math.sin(angle);
    const ry = y * Math.cos(pitch) - rz * Math.sin(pitch) + floatY;
    const k = 3.8 / (3.8 - rz * Math.cos(pitch) - y * Math.sin(pitch));
    mark.pin.style.left = (w / 2 + rx * zoom * k * h / 2) + 'px';
    mark.pin.style.top = (h / 2 - ry * zoom * k * h / 2) + 'px';
  }
}

function createRenderer(targetCanvas, context) {
  const program = context.createProgram();
  for (const [kind, source] of [[context.VERTEX_SHADER, `
    attribute vec3 point;
    attribute vec2 uv;
    varying vec2 tex;
    varying vec3 vPos;
    varying float light, spotGlow, sheen;
    uniform vec2 turn, scale, spotPos;
    uniform float detailShift, side, rigid, floatOffset, spotStrength, lightPhase;
    void main() {
      float hem = smoothstep(.25, 1., uv.y);
      float sway = (1. - rigid) * hem * sin(turn.x) * .042 * sin(uv.y * 3.2 + uv.x * 4.);
      float x = (point.x + sway) * cos(turn.x) + side * point.z * sin(turn.x);
      float z = side * point.z * cos(turn.x) - point.x * sin(turn.x);
      float y = point.y * cos(turn.y) - z * sin(turn.y) + floatOffset;
      z = z * cos(turn.y) + point.y * sin(turn.y);
      float perspective = 3.8 / (3.8 - z);
      gl_Position = vec4(vec2(x, y - detailShift) * scale * perspective, -z * .5, 1.);
      tex = uv;
      vPos = vec3(x, y, z);
      light = .96 + .18 * z - .09 * x + .035 * point.y;
      vec2 sp = vec2(spotPos.x * .72, spotPos.y * .92);
      float dSpot = length(vec2(x, y) - sp);
      spotGlow = exp(-dSpot * dSpot * 2.4) * max(0., z + .38) * spotStrength;
      float sweep = sin(turn.x * 1.45 + lightPhase) * .48;
      float glint = exp(-pow((x - mix(sweep, sp.x, clamp(spotStrength, 0., 1.))) / .38, 2.)) * max(0., z + .16);
      sheen = glint * (rigid > .5 ? .24 : .15);
    }`], [context.FRAGMENT_SHADER, `
    precision mediump float;
    varying vec2 tex;
    varying vec3 vPos;
    varying float light, spotGlow, sheen;
    uniform sampler2D fabric;
    uniform float lining, solid, profileBlend, metallic, flipBack;
    uniform vec3 profileCloth;
    void main() {
      vec2 uvSample = flipBack > .5 ? vec2(1. - tex.x, tex.y) : tex;
      vec4 c = texture2D(fabric, uvSample);
      if (solid < .5 && c.a < .45) discard;
      vec3 texRgb = metallic > .5 ? c.rgb : mix(profileCloth, c.rgb, smoothstep(.52, .92, c.a));
      float luma = dot(texRgb, vec3(.299, .587, .114));
      vec3 keyLit = texRgb * (light + spotGlow * .24);
      vec3 highlight = (sheen * (metallic > .5 ? 1.2 : .85) + spotGlow * .12) * smoothstep(.20, .86, luma) * vec3(1., .95, .84);
      vec3 color = keyLit + highlight;
      if (lining > .5 && !gl_FrontFacing) {
        vec2 local = (tex - vec2(.5, .46)) * vec2(1.9, 1.4);
        float curve = clamp(dot(local, local), 0., 1.);
        float brushed = .017 * sin(tex.y * 1280. + 5. * sin(tex.x * 7.));
        float value = .37 + .19 * curve - .075 * local.x + .04 * cos(tex.y * 15.) + brushed;
        color = vec3(value * .98, value, value * 1.025);
      }
      float fabricShade = clamp(dot(color - profileCloth, vec3(.2126, .7152, .0722)), -.16, .16);
      vec3 profile = profileCloth * (light + spotGlow * .16) + fabricShade * .45;
      color = mix(color, profile, profileBlend);
      gl_FragColor = vec4(color, 1.);
    }`]]) {
    const shader = context.createShader(kind);
    context.shaderSource(shader, source);
    context.compileShader(shader);
    if (!context.getShaderParameter(shader, context.COMPILE_STATUS)) throw Error(context.getShaderInfoLog(shader));
    context.attachShader(program, shader);
  }
  context.linkProgram(program);
  if (!context.getProgramParameter(program, context.LINK_STATUS)) throw Error('Mesh program unavailable');
  context.useProgram(program);
  context.enable(context.DEPTH_TEST);
  context.enable(context.CULL_FACE);

  const buffer = context.createBuffer();
  context.bindBuffer(context.ARRAY_BUFFER, buffer);
  for (const [name, size, offset] of [['point', 3, 0], ['uv', 2, 12]]) {
    const loc = context.getAttribLocation(program, name);
    context.enableVertexAttribArray(loc);
    context.vertexAttribPointer(loc, size, context.FLOAT, false, 20, offset);
  }
  const textures = Array.from({ length: 2 }, () => {
    const texture = context.createTexture();
    context.bindTexture(context.TEXTURE_2D, texture);
    for (const [key, value] of [
      [context.TEXTURE_MIN_FILTER, context.LINEAR],
      [context.TEXTURE_MAG_FILTER, context.LINEAR],
      [context.TEXTURE_WRAP_S, context.CLAMP_TO_EDGE],
      [context.TEXTURE_WRAP_T, context.CLAMP_TO_EDGE],
    ]) context.texParameteri(context.TEXTURE_2D, key, value);
    return texture;
  });

  const uRotation = context.getUniformLocation(program, 'turn');
  const uScale = context.getUniformLocation(program, 'scale');
  const uSpotPos = context.getUniformLocation(program, 'spotPos');
  const uSpotStrength = context.getUniformLocation(program, 'spotStrength');
  const uLightPhase = context.getUniformLocation(program, 'lightPhase');
  const uProfileCloth = context.getUniformLocation(program, 'profileCloth');
  const uProfileBlend = context.getUniformLocation(program, 'profileBlend');
  const uRigid = context.getUniformLocation(program, 'rigid');
  const uMetallic = context.getUniformLocation(program, 'metallic');
  const uFloat = context.getUniformLocation(program, 'floatOffset');
  const uDetailShift = context.getUniformLocation(program, 'detailShift');
  const uLining = context.getUniformLocation(program, 'lining');
  const uSolid = context.getUniformLocation(program, 'solid');
  const uSide = context.getUniformLocation(program, 'side');
  const uFlipBack = context.getUniformLocation(program, 'flipBack');

  let count = 0, rimCount = 0, aspect = 1, accessoryMode = false, depthAt = () => 0;

  return {
    getAspect() { return aspect; },
    set(image, back, opts = {}) {
      aspect = image.width / image.height || 0.75;
      accessoryMode = Boolean(opts.accessory);

      const sample = document.createElement('canvas');
      const nx = 100, ny = 140, width = nx + 1;
      sample.width = width;
      sample.height = ny + 1;
      const ctx = sample.getContext('2d');
      ctx.drawImage(image, 0, 0, width, ny + 1);
      const pixels = ctx.getImageData(0, 0, width, ny + 1).data;
      const vertices = [], rows = [], rim = [];
      const fullLength = aspect < 0.63;

      const clothSamples = [[], [], []];
      let fSumX = 0, fSumY = 0, fMass = 0;
      for (let y = 0; y <= ny; y++) {
        for (let x = 0; x <= nx; x++) {
          const pixel = (y * width + x) * 4;
          const a = pixels[pixel + 3];
          if (a > 127) {
            fSumX += x / nx;
            fSumY += y / ny;
            fMass++;
          }
          if (y >= 15 && y < ny * 0.75 && a >= 230 && (accessoryMode || x <= nx * 0.33 || x >= nx * 0.67)) {
            clothSamples.forEach((channel, c) => channel.push(pixels[pixel + c]));
          }
        }
      }
      const clothRgb = clothSamples.map(channel => {
        channel.sort((a, b) => a - b);
        return (channel[Math.floor(channel.length / 2)] ?? 50) / 255;
      });
      context.uniform3fv(uProfileCloth, clothRgb);

      // Distance transform gives smooth rounded sculptural volume matching each piece's exact silhouette.
      const dist = new Float32Array(width * (ny + 1));
      for (let j = 0; j <= ny; j++) {
        for (let i = 0; i <= nx; i++) {
          const k = j * width + i;
          dist[k] = i && j && i < nx && j < ny && pixels[k * 4 + 3] > 95
            ? Math.min(dist[k - 1] + aspect / nx, dist[k - width] + 1 / ny)
            : 0;
        }
      }
      for (let j = ny - 1; j > 0; j--) {
        for (let i = nx - 1; i > 0; i--) {
          const k = j * width + i;
          dist[k] = Math.min(dist[k], dist[k + 1] + aspect / nx, dist[k + width] + 1 / ny);
        }
      }
      for (let j = 0; j <= ny; j++) {
        const row = [];
        for (let i = 0; i <= nx; i++) {
          const u = i / nx, v = j / ny, d = dist[j * width + i];
          let z;
          if (accessoryMode) {
            const radius = aspect > 1.35 ? 0.14 : 0.18;
            const t = Math.min(1, d / radius);
            z = 0.004 + radius * Math.sqrt(t * (2 - t));
          } else {
            const waist = fullLength ? 0.36 : 0.69;
            const waistCurve = Math.exp(-Math.pow((v - waist) / 0.13, 2));
            const chest = Math.exp(-Math.pow((v - waist * 0.48) / 0.18, 2));
            const radius = (fullLength ? 0.24 : 0.31) * (1 + 0.17 * chest - 0.23 * waistCurve);
            const t = Math.min(1, d / radius);
            z = 0.002 + radius * Math.sqrt(t * (2 - t)) * (1 + 0.035 * Math.sin(u * 24 + v * 4));
          }
          row.push([(u * 2 - 1) * aspect, 1 - 2 * v, z, u, v]);
        }
        rows.push(row);
      }
      depthAt = (u, v) => rows[Math.round(v * ny)][Math.round(u * nx)][2];

      function node(i, j) {
        if (i >= 0 && i <= nx && j >= 0 && j <= ny) {
          return { p: rows[j][i], a: pixels[(j * width + i) * 4 + 3] };
        }
        const u = i / nx, v = j / ny;
        return { p: [(2 * u - 1) * aspect, 1 - 2 * v, 0.021, u, v], a: 0 };
      }
      function triangle(tri) {
        const poly = [], edge = [];
        for (let n = 0; n < 3; n++) {
          const a = tri[n], b = tri[(n + 1) % 3];
          if (a.a > 127.5) poly.push(a.p);
          if ((a.a > 127.5) === (b.a > 127.5)) continue;
          const t = (127.5 - a.a) / (b.a - a.a);
          const p = a.p.map((value, k) => value + (b.p[k] - value) * t);
          p[2] = accessoryMode ? 0.004 : 0.002;
          const inner = a.a > b.a ? a.p : b.p;
          const ix = Math.max(1, Math.min(nx - 1, Math.round(inner[3] * nx)));
          const iy = Math.max(1, Math.min(ny - 1, Math.round(inner[4] * ny)));
          const k = iy * width + ix;
          const gx = dist[k + 1] - dist[k - 1], gy = dist[k + width] - dist[k - width];
          const length = Math.hypot(gx, gy) || 1;
          p[3] = Math.max(0, Math.min(1, inner[3] + 2.4 * gx / (length * nx)));
          p[4] = Math.max(0, Math.min(1, inner[4] + 2.4 * gy / (length * ny)));
          poly.push(p);
          edge.push(p);
        }
        for (let n = 1; n + 1 < poly.length; n++) {
          vertices.push(...poly[0], ...poly[n], ...poly[n + 1]);
        }
        if (edge.length === 2) {
          const [a, b] = edge, ar = [...a], br = [...b];
          ar[2] *= -1; br[2] *= -1;
          rim.push(...a, ...b, ...ar, ...b, ...br, ...ar);
        }
      }
      for (let j = -1; j <= ny; j++) {
        for (let i = -1; i <= nx; i++) {
          const a = node(i, j), b = node(i + 1, j), c = node(i, j + 1), d = node(i + 1, j + 1);
          triangle([a, b, c]);
          triangle([b, d, c]);
        }
      }
      count = vertices.length / 5;
      rimCount = rim.length / 5;
      context.bindBuffer(context.ARRAY_BUFFER, buffer);
      context.bufferData(context.ARRAY_BUFFER, new Float32Array(vertices.concat(rim)), context.STATIC_DRAW);

      let backSource = back;
      if (!accessoryMode && back && back !== image && fMass > 0) {
        ctx.clearRect(0, 0, width, ny + 1);
        ctx.drawImage(back, 0, 0, width, ny + 1);
        const bp = ctx.getImageData(0, 0, width, ny + 1).data;
        let bSumX = 0, bSumY = 0, bMass = 0;
        for (let y = 0; y <= ny; y++) {
          for (let x = 0; x <= nx; x++) {
            if (bp[(y * width + x) * 4 + 3] > 127) {
              bSumX += x / nx;
              bSumY += y / ny;
              bMass++;
            }
          }
        }
        if (bMass > 0) {
          const bw = back.width || 900, bh = back.height || 1200;
          const fx = fSumX / fMass, fy = fSumY / fMass;
          const bx = bSumX / bMass, by = bSumY / bMass;
          const shiftX = ((1 - fx) - bx) * bw;
          const shiftY = (fy - by) * bh;
          const aligned = document.createElement('canvas');
          aligned.width = bw;
          aligned.height = bh;
          const actx = aligned.getContext('2d');
          actx.fillStyle = `rgb(${clothRgb.map(v => Math.round(v * 255)).join(',')})`;
          actx.fillRect(0, 0, bw, bh);
          actx.save();
          actx.filter = 'blur(18px)';
          actx.drawImage(back, shiftX, shiftY, bw, bh);
          actx.filter = 'blur(5px)';
          actx.drawImage(back, shiftX, shiftY, bw, bh);
          actx.restore();
          actx.drawImage(back, shiftX, shiftY, bw, bh);
          backSource = aligned;
        }
      }

      const pair = [image, backSource];
      for (const [i, source] of pair.entries()) {
        context.bindTexture(context.TEXTURE_2D, textures[i]);
        context.texImage2D(context.TEXTURE_2D, 0, context.RGBA, context.RGBA, context.UNSIGNED_BYTE, source);
      }
    },
    positionPins() { positionPins(aspect, depthAt); },
    draw(angleVal, pitchVal, yOffset = 0, { sx = 0, sy = 0, sStrength = 0.65, phase = 0 } = {}) {
      const dpr = Math.min(devicePixelRatio || 1, 2);
      const w = Math.round(targetCanvas.clientWidth * dpr), h = Math.round(targetCanvas.clientHeight * dpr);
      if (!w || !h) return;
      if (targetCanvas.width !== w || targetCanvas.height !== h) {
        targetCanvas.width = w;
        targetCanvas.height = h;
      }
      context.viewport(0, 0, w, h);
      context.clear(context.COLOR_BUFFER_BIT | context.DEPTH_BUFFER_BIT);
      const zoom = Math.min(0.88, 0.88 * w / h / aspect) * userZoom;
      context.uniform2f(uScale, zoom * h / w, zoom);
      context.uniform1f(uDetailShift, 0);
      context.uniform2f(uRotation, angleVal, pitchVal);
      context.uniform2f(uSpotPos, sx, sy);
      context.uniform1f(uSpotStrength, sStrength);
      context.uniform1f(uLightPhase, phase);
      context.uniform1f(uRigid, accessoryMode ? 1 : 0);
      context.uniform1f(uMetallic, accessoryMode ? 1 : 0);
      context.uniform1f(uFloat, yOffset);

      const profile = Math.max(0, 1 - Math.abs(Math.cos(angleVal)) / 0.55);
      const blend = (accessoryMode ? 0.42 : 1) * profile * profile * (3 - 2 * profile);
      context.uniform1f(uProfileBlend, blend);

      context.enable(context.CULL_FACE);
      for (let i = 0; i < 2; i++) {
        context.uniform1f(uLining, 0);
        context.uniform1f(uSolid, 1);
        context.uniform1f(uFlipBack, !accessoryMode && i === 1 ? 1 : 0);
        context.frontFace(i ? context.CCW : context.CW);
        context.bindTexture(context.TEXTURE_2D, textures[i]);
        context.uniform1f(uSide, i ? -1 : 1);
        context.drawArrays(context.TRIANGLES, 0, count);
      }
      context.disable(context.CULL_FACE);
      context.uniform1f(uSide, 1);
      context.uniform1f(uSolid, 1);
      context.uniform1f(uLining, 0);
      context.uniform1f(uFlipBack, 0);
      context.uniform1f(uProfileBlend, accessoryMode ? blend : Math.max(blend, 0.92));
      context.bindTexture(context.TEXTURE_2D, textures[0]);
      context.drawArrays(context.TRIANGLES, count, rimCount);
    },
  };
}

try {
  if (gl) renderer = createRenderer(canvas, gl);
} catch (error) {
  console.warn(error);
}
if (!renderer) {
  for (const id of ['left', 'right']) document.getElementById(id).hidden = true;
  stage.setAttribute('aria-label', 'Piece photograph. Use Macro zoom to inspect fabric details.');
}

function updateBackdropSpotlight(nx, ny, active) {
  const px = (50 + nx * 36).toFixed(1) + '%';
  const py = (48 - ny * 36).toFixed(1) + '%';
  stage.style.setProperty('--spot-x', px);
  stage.style.setProperty('--spot-y', py);
  stage.style.setProperty('--spot-a', active.toFixed(2));
}

function updateOrbitUi(currentAngle) {
  const TAU = Math.PI * 2;
  const norm = ((currentAngle % TAU) + TAU) % TAU;
  if (orbitDot) {
    const cx = 120 - 108 * Math.sin(norm);
    const cy = 20 + 12 * Math.cos(norm);
    orbitDot.setAttribute('cx', cx.toFixed(1));
    orbitDot.setAttribute('cy', cy.toFixed(1));
  }
  const sx = (-Math.sin(norm) * 18).toFixed(1) + 'px';
  const sc = (1 - 0.08 * Math.abs(Math.sin(norm)) + Math.max(0, userZoom - 1) * 0.06).toFixed(3);
  stage.style.setProperty('--shadow-x', sx);
  stage.style.setProperty('--shadow-scale', sc);
}

const t0 = performance.now();
function drawStage(now = performance.now()) {
  const t = (now - t0) / 1000;
  if (renderer && !canvas.hidden) {
    renderer.positionPins();
    renderer.draw(angle, pitch, floatY, {
      sx: spotX,
      sy: spotY,
      sStrength: 0.55 + spotActive * 0.75,
      phase: t * 0.7,
    });
  } else if (frontPhoto?.naturalWidth) {
    positionPins(frontPhoto.naturalWidth / frontPhoto.naturalHeight, () => 0);
  }
  if (canvas.hidden) {
    const flip = !renderer && activeItem && Math.cos(base) < 0 ? -1 : 1;
    fallback.style.transform = userZoom > 1.005 || flip < 0 ? `scale(${flip * userZoom}, ${userZoom})` : '';
  }
  updateBackdropSpotlight(spotX, spotY, 0.35 + spotActive * 0.65);
  updateOrbitUi(angle);
}

function ensureLoop() {
  if (rafId) return;
  rafId = requestAnimationFrame(tick);
}

function tick(now) {
  rafId = 0;
  const t = (now - t0) / 1000;
  const reduce = still.matches;

  if (!reduce && STAGE_FX.idleBreath && renderer && !canvas.hidden && !drag && !hoveringStage && !pinned && !macroMode) {
    if (isAccessoryItem(activeItem)) {
      const wantA = base + Math.sin(t * 0.72) * 0.42;
      const wantP = Math.sin(t * 0.48) * 0.085;
      floatY = Math.sin(t * 1.15) * 0.022;
      angle += (wantA - angle) * 0.08;
      pitch += (wantP - pitch) * 0.08;
      spotTargetX = Math.sin(t * 0.85) * 0.55;
      spotTargetY = Math.cos(t * 0.55) * 0.25;
      spotActive += (0.55 - spotActive) * 0.06;
    } else {
      const wantA = base + Math.sin(t * 0.62) * 0.16;
      const wantP = Math.sin(t * 0.44) * 0.036;
      floatY = Math.sin(t * 0.9) * 0.008;
      angle += (wantA - angle) * 0.06;
      pitch += (wantP - pitch) * 0.06;
      spotTargetX = Math.sin(t * 0.65) * 0.52;
      spotTargetY = 0.15 + Math.cos(t * 0.45) * 0.25;
      spotActive += (0.42 - spotActive) * 0.05;
    }
  } else {
    angle += (target - angle) * (reduce ? 1 : 0.18);
    pitch += (tilt - pitch) * (reduce ? 1 : 0.18);
    floatY *= 0.84;
    const wantSpot = hoveringStage || pinned || macroMode ? 1 : 0.25;
    spotActive += (wantSpot - spotActive) * 0.12;
  }

  spotX += (spotTargetX - spotX) * 0.14;
  spotY += (spotTargetY - spotY) * 0.14;
  userZoom += (targetZoom - userZoom) * (reduce ? 1 : 0.18);
  drawStage(now);

  const moving = !reduce && STAGE_FX.idleBreath && renderer && !canvas.hidden;
  const settling = Math.abs(target - angle) + Math.abs(tilt - pitch) + Math.abs(spotTargetX - spotX) + Math.abs(targetZoom - userZoom) > 0.002;
  if (moving || settling) {
    rafId = requestAnimationFrame(tick);
  }
}

function syncBackButtonLabel() {
  const back = Math.cos(base) < -0.2;
  reverseBtn.textContent = back ? 'View front' : 'View back';
}

function rotate(x, y = 0) {
  target = x;
  tilt = y;
  if (still.matches) {
    angle = target;
    pitch = y;
  }
  ensureLoop();
}

function turn(x) {
  base = x;
  rotate(base);
  syncBackButtonLabel();
  if (!renderer && activeItem) {
    const [frontSrc, backSrc] = formUrls(activeItem);
    const back = Math.cos(base) < -0.2;
    fallback.src = back ? backSrc : frontSrc;
    fallback.style.scale = back && isAccessoryItem(activeItem) ? '-1 1' : '1';
    fallback.alt = activeItem[1] + (back ? ' rear view' : ' front view');
  }
}

function stagePointerToImageUV(clientX, clientY) {
  if (!frontPhoto?.naturalWidth) return null;
  const r = stage.getBoundingClientRect();
  const px = clientX - r.left, py = clientY - r.top;
  const aspect = renderer ? renderer.getAspect() : (frontPhoto.naturalWidth / frontPhoto.naturalHeight);
  const zoom = Math.min(0.88, 0.88 * r.width / r.height / aspect) * userZoom;
  const halfH = zoom * r.height / 2;
  const halfW = halfH * aspect;
  const u = (px - (r.width / 2 - halfW)) / (2 * halfW);
  const v = (py - (r.height / 2 - halfH)) / (2 * halfH);
  return { u, v, px, py, inside: u >= 0.04 && u <= 0.96 && v >= 0.02 && v <= 0.98 };
}

function syncZoomUi() {
  if (!zoomPill || !zoomLabel) return;
  const zoomed = targetZoom > 1.02;
  zoomPill.hidden = !zoomArmed && !zoomed;
  stage.classList.toggle('zoom-armed', zoomArmed);
  zoomLabel.textContent = zoomArmed
    ? `Zoom ${targetZoom.toFixed(1)}x · Scroll`
    : `Zoom ${targetZoom.toFixed(1)}x`;
}

function setZoom(next, arm = zoomArmed) {
  targetZoom = Math.max(1, Math.min(2.6, next <= 1.02 ? 1 : next));
  if (still.matches) userZoom = targetZoom;
  zoomArmed = arm;
  syncZoomUi();
  ensureLoop();
}

if (zoomResetBtn) {
  zoomResetBtn.onclick = e => {
    e.stopPropagation();
    setZoom(1, false);
  };
}

stage.onpointerdown = e => {
  if (e.button !== 0 || e.target.closest('button, .fabric-pin, #stage-zoom-pill')) return;
  if (pinch) return;
  pointerStart = { id: e.pointerId, x: e.clientX, y: e.clientY, type: e.pointerType, moved: false };
  drag = { id: e.pointerId, x: e.clientX, base };
  stage.setPointerCapture(e.pointerId);
  ensureLoop();
};

stage.onpointerenter = e => {
  if (e.pointerType === 'mouse') {
    hoveringStage = true;
    ensureLoop();
  }
};

stage.onpointermove = e => {
  if (pinch) return;
  if (e.target.closest('.fabric-pin, #stage-zoom-pill')) return;
  const r = stage.getBoundingClientRect();
  const nx = ((e.clientX - r.left) / r.width - 0.5) * 2;
  const ny = (0.5 - (e.clientY - r.top) / r.height) * 2;
  spotTargetX = Math.max(-1, Math.min(1, nx));
  spotTargetY = Math.max(-1, Math.min(1, ny));

  if (pointerStart?.id === e.pointerId && Math.hypot(e.clientX - pointerStart.x, e.clientY - pointerStart.y) > 6) {
    pointerStart.moved = true;
  }

  if (drag?.id === e.pointerId) {
    turn(drag.base + (e.clientX - drag.x) * Math.PI * 2 / stage.clientWidth);
    return;
  }

  if (e.pointerType === 'mouse') {
    hoveringStage = true;
    if (macroMode && Math.cos(angle) > 0.5) {
      const hit = stagePointerToImageUV(e.clientX, e.clientY);
      if (hit?.inside) {
        freeHover = true;
        showLoupeAt(hit.u, hit.v, 'Macro fabric view', { followPx: { x: hit.px, y: hit.py } });
      } else {
        freeHover = false;
        if (!pinned) loupe.hidden = true;
      }
      if (!still.matches) {
        rotate(base + nx * 0.14, -ny * 0.05);
      }
      return;
    }
    if (!still.matches) {
      rotate(base + nx * 0.32, -ny * 0.09);
    }
  }
};

function releaseDrag(e) {
  if (e && pointerStart?.id === e.pointerId && !pointerStart.moved && pointerStart.type === 'mouse' && !e.target?.closest?.('button, .fabric-pin, #stage-zoom-pill')) {
    zoomArmed = !zoomArmed;
    syncZoomUi();
  }
  if (!e || pointerStart?.id === e.pointerId) pointerStart = null;
  drag = null;
}
stage.onpointerup = releaseDrag;
stage.onlostpointercapture = releaseDrag;
stage.onpointerleave = () => {
  hoveringStage = false;
  freeHover = false;
  if (!pinned) loupe.hidden = true;
  if (!drag) rotate(base, 0);
};

stage.addEventListener('wheel', e => {
  if (!zoomArmed) return;
  e.preventDefault();
  const factor = e.deltaY < 0 ? 1.12 : 0.89;
  setZoom(targetZoom * factor, true);
}, { passive: false });

document.addEventListener('pointerdown', e => {
  if (zoomArmed && !stage.contains(e.target)) {
    zoomArmed = false;
    syncZoomUi();
  }
});

const touchDist = touches => Math.hypot(
  touches[0].clientX - touches[1].clientX,
  touches[0].clientY - touches[1].clientY
);
stage.addEventListener('touchstart', e => {
  if (e.touches.length === 2) {
    e.preventDefault();
    drag = null;
    pointerStart = null;
    pinch = { startDist: Math.max(10, touchDist(e.touches)), startZoom: targetZoom };
  }
}, { passive: false });
stage.addEventListener('touchmove', e => {
  if (e.touches.length === 2 && pinch) {
    e.preventDefault();
    setZoom(pinch.startZoom * (touchDist(e.touches) / pinch.startDist), false);
  }
}, { passive: false });
const endPinch = e => {
  if (e.touches.length < 2) pinch = null;
};
stage.addEventListener('touchend', endPinch);
stage.addEventListener('touchcancel', endPinch);

reverseBtn.onclick = () => {
  const TAU = Math.PI * 2;
  const showingBack = Math.cos(base) < -0.2;
  const targetAngle = showingBack
    ? Math.round(base / TAU) * TAU
    : Math.round((base - Math.PI) / TAU) * TAU + Math.PI;
  turn(targetAngle);
};
document.querySelector('#left').onclick = () => turn(base - Math.PI / 4);
document.querySelector('#right').onclick = () => turn(base + Math.PI / 4);

stage.onkeydown = e => {
  if (['ArrowRight', 'ArrowLeft'].includes(e.key)) {
    e.preventDefault();
    turn(base + (e.key === 'ArrowRight' ? 1 : -1) * Math.PI / 4);
  }
};

function loadImage(srcUrl, { priority = '' } = {}) {
  if (imageCache.has(srcUrl)) return imageCache.get(srcUrl);
  const promise = new Promise((resolve, reject) => {
    const im = new Image();
    im.decoding = 'async';
    if (priority && 'fetchPriority' in im) im.fetchPriority = priority;
    const finish = () => resolve(im);
    im.onerror = () => {
      imageCache.delete(srcUrl);
      reject(new Error('Failed to load ' + srcUrl));
    };
    im.src = srcUrl;
    if (typeof im.decode === 'function') {
      im.decode().then(finish, () => {
        if (im.complete && im.naturalWidth > 0) finish();
        else im.onload = finish;
      });
    } else {
      im.onload = finish;
    }
  });
  imageCache.set(srcUrl, promise);
  return promise;
}

function loadForm(item, opts = {}) {
  const key = item[0];
  if (formCache.has(key)) return formCache.get(key);
  const promise = Promise.all(formUrls(item).map(srcUrl => loadImage(srcUrl, opts))).catch(err => {
    formCache.delete(key);
    throw err;
  });
  formCache.set(key, promise);
  return promise;
}

function triggerRunwayReveal(dir = 1) {
  if (!STAGE_FX.runwayReveal || still.matches) return;
  stage.style.setProperty('--reveal-dir', String(dir < 0 ? -1 : 1));
  stage.classList.remove('is-revealing');
  void stage.offsetWidth;
  stage.classList.add('is-revealing');
  clearTimeout(revealTimer);
  revealTimer = setTimeout(() => stage.classList.remove('is-revealing'), 760);
}

new ResizeObserver(() => drawStage()).observe(stage);

export function showModel(item, { dir = 0 } = {}) {
  activeItem = item;
  const [id, name, type] = item;
  const token = ++version;
  const [url] = formUrls(item);
  const accessory = isAccessoryItem(item);

  document.querySelector('#stageName').textContent = name;
  document.querySelector('#stageType').textContent = type;
  magnify.textContent = 'Macro zoom';
  reverseBtn.hidden = false;
  stage.dataset.viewMode = '360';
  stage.setAttribute('aria-label', 'Interactive 3D showcase. Drag horizontally or use arrow keys to rotate 360 degrees.');

  base = 0; angle = 0; pitch = 0; target = 0; tilt = 0; floatY = 0;
  userZoom = 1; targetZoom = 1; zoomArmed = false; syncZoomUi();
  turn(0);

  document.querySelector('#view-note').textContent = 'Drag to rotate 360°, move across the piece to aim the studio light, or click Macro zoom.';

  const showSwitch = hasShownInitial;
  hasShownInitial = true;
  if (showSwitch) triggerRunwayReveal(dir || 1);

  loadImage(url, { priority: 'high' }).then(im => {
    if (token !== version) return;
    frontPhoto = im;
    drawStage();
    if (inspected) inspect(inspected);
  }).catch(() => {});

  preparePins(item);
  pins.hidden = true;
  fallback.src = url;
  fallback.alt = name;
  fallback.hidden = false;
  canvas.hidden = true;

  if (renderer) {
    loadForm(item, { priority: 'high' }).then(images => {
      if (token !== version) return;
      frontPhoto = images[0];
      renderer.set(images[0], images[1], { accessory });
      canvas.hidden = false;
      fallback.hidden = true;
      drawStage();
      ensureLoop();
    }).catch(() => {});
  }
}

// Live WebGL 3D model hover on desktop + tap/long-press on mobile wardrobe & accessory cards
let cardCanvas, cardRenderer, hovered, hoverVersion = 0, cardRaf = 0;

function ensureCardRenderer() {
  if (cardRenderer) return true;
  cardCanvas = document.createElement('canvas');
  cardCanvas.setAttribute('aria-hidden', 'true');
  const context = cardCanvas.getContext('webgl', { alpha: true, antialias: true, premultipliedAlpha: false });
  if (!context) return false;
  cardRenderer = createRenderer(cardCanvas, context);
  return true;
}

function startTouchCardSpin(surface, item) {
  if (hovered === surface && cardRaf) {
    restoreStage();
    return;
  }
  restoreStage();
  if (!ensureCardRenderer()) return;
  surface.classList.add('is-tilting');
  const token = ++hoverVersion;
  hovered = surface;
  loadForm(item).then(images => {
    if (token !== hoverVersion) return;
    cardRenderer.set(images[0], images[1], { accessory: isAccessoryItem(item) });
    surface.append(cardCanvas);
    const start = performance.now();
    const step = now => {
      if (token !== hoverVersion || hovered !== surface || cardCanvas?.parentElement !== surface) return;
      const t = (now - start) / 1000;
      const nx = Math.sin(t * 1.45) * 0.65;
      const ny = Math.cos(t * 0.95) * 0.25;
      surface.style.setProperty('--gx', (50 + nx * 40).toFixed(1) + '%');
      surface.style.setProperty('--gy', (46 - ny * 34).toFixed(1) + '%');
      surface.style.setProperty('--sx', (-nx * 14).toFixed(1) + 'px');
      cardRenderer.draw(nx * 0.62, -ny * 0.12, 0, { sx: nx, sy: ny, sStrength: 1.15, phase: t * 0.7 });
      cardRaf = requestAnimationFrame(step);
    };
    cardRaf = requestAnimationFrame(step);
  }).catch(() => {});
}

export function attachHover(surface, item) {
  if (!renderer || still.matches) return;
  let pressTimer = 0, touchStart = null, longPressed = false;
  const finePointer = matchMedia('(hover:hover) and (pointer:fine)').matches;

  surface.onpointerdown = e => {
    if (e.pointerType === 'mouse' || e.button !== 0) return;
    touchStart = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
    longPressed = false;
    clearTimeout(pressTimer);
    pressTimer = setTimeout(() => {
      if (touchStart && !touchStart.moved) {
        longPressed = true;
        surface.dataset.skipClickUntil = String(Date.now() + 500);
        startTouchCardSpin(surface, item);
      }
    }, 300);
  };

  surface.onpointerenter = e => {
    if (e.pointerType !== 'mouse' || !finePointer) return;
    surface.classList.add('is-tilting');
    if (!ensureCardRenderer()) return;
    const token = ++hoverVersion;
    hovered = surface;
    loadForm(item).then(images => {
      if (token !== hoverVersion) return;
      cardRenderer.set(images[0], images[1], { accessory: isAccessoryItem(item) });
      surface.append(cardCanvas);
      cardRenderer.draw(0, 0, 0, { sx: 0, sy: 0.1, sStrength: 0.85, phase: 0 });
    }).catch(() => {});
  };

  surface.onpointermove = e => {
    if (e.pointerType !== 'mouse') {
      if (touchStart?.id === e.pointerId && Math.hypot(e.clientX - touchStart.x, e.clientY - touchStart.y) > 10) {
        touchStart.moved = true;
        clearTimeout(pressTimer);
      }
      return;
    }
    if (!finePointer) return;
    const rect = surface.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
    const ny = (0.5 - (e.clientY - rect.top) / rect.height) * 2;
    surface.style.setProperty('--gx', (50 + nx * 42).toFixed(1) + '%');
    surface.style.setProperty('--gy', (48 - ny * 38).toFixed(1) + '%');
    surface.style.setProperty('--sx', (-nx * 14).toFixed(1) + 'px');
    if (cardCanvas?.parentElement !== surface) return;
    cardRenderer.draw(nx * 0.62, -ny * 0.12, 0, { sx: nx, sy: ny, sStrength: 1.15, phase: 0 });
  };

  const endTouch = e => {
    if (e.pointerType === 'mouse') return;
    clearTimeout(pressTimer);
    if (longPressed) surface.dataset.skipClickUntil = String(Date.now() + 500);
    touchStart = null;
  };
  surface.onpointerup = endTouch;
  surface.onpointercancel = endTouch;

  surface.onpointerleave = e => {
    if (e.pointerType !== 'mouse') return;
    surface.classList.remove('is-tilting');
    surface.style.setProperty('--gx', '46%');
    surface.style.setProperty('--gy', '38%');
    surface.style.setProperty('--sx', '0px');
    if (hovered === surface) restoreStage();
  };
}

export function restoreStage() {
  hoverVersion++;
  if (cardRaf) {
    cancelAnimationFrame(cardRaf);
    cardRaf = 0;
  }
  if (hovered) {
    hovered.classList.remove('is-tilting');
    hovered.style.setProperty('--gx', '46%');
    hovered.style.setProperty('--gy', '38%');
    hovered.style.setProperty('--sx', '0px');
  }
  hovered = null;
  cardCanvas?.remove();
}

magnify.onclick = () => {
  if (pinned) {
    pinned = null;
    macroMode = false;
    freeHover = false;
    inspect(null);
    return;
  }
  macroMode = !macroMode;
  freeHover = false;
  if (macroMode) {
    if (Math.cos(base) < 0) turn(Math.round(base / (Math.PI * 2)) * Math.PI * 2);
    if (marks[0]) {
      const [label, u, v] = marks[0].data;
      showLoupeAt(u, v, label + ' · Move cursor to scan');
    }
  } else {
    loupe.hidden = true;
  }
  magnify.setAttribute('aria-pressed', String(macroMode));
  stage.classList.toggle('macro-active', macroMode);
  drawStage();
};

document.querySelector('.exhibit').addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    pinned = null;
    macroMode = false;
    freeHover = false;
    zoomArmed = false;
    syncZoomUi();
    loupe.hidden = true;
    inspect(null);
  }
});
