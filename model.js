let activeItem, frontPhoto;
const canvas = document.querySelector('#model');
const stage = canvas.parentElement;
const fallback = document.querySelector('#fallback');
const gl = canvas.getContext('webgl', { alpha: true, antialias: true, premultipliedAlpha: false });
const still = matchMedia('(prefers-reduced-motion: reduce)');

let base = 0, drag = null, hoveringStage = false;
let renderer, angle = 0, pitch = 0, target = 0, tilt = 0, version = 0;
let angVel = 0, targetTilt = 0, devTiltX = 0, devTiltY = 0;
let rafId = 0, floatY = 0, lastNow = 0;
let spotX = 0, spotY = -0.15, spotTargetX = 0, spotTargetY = -0.15, spotActive = 0;
let macroMode = false, freeHover = false;
let userZoom = 1, targetZoom = 1, zoomArmed = false, pinch = null, pointerStart = null;
let currentMood = 'atelier';
let showcaseMode = false;
let freezeMode = false;

const MOODS = {
  atelier: {
    key: [1.04, 0.99, 0.91],
    fill: [0.34, 0.31, 0.27],
    rim: [0.95, 0.83, 0.58],
    ambient: [0.24, 0.23, 0.21],
  },
  daylight: {
    key: [1.00, 1.01, 1.03],
    fill: [0.36, 0.38, 0.42],
    rim: [0.92, 0.95, 1.00],
    ambient: [0.27, 0.28, 0.30],
  },
  evening: {
    key: [1.08, 0.88, 0.64],
    fill: [0.22, 0.25, 0.34],
    rim: [1.00, 0.78, 0.42],
    ambient: [0.17, 0.17, 0.20],
  },
};

const isAccessoryItem = item => item?.[2] === 'Accessories';

// Coordinates are normalized to the cropped piece photograph used as the mesh texture.
const features = {
  modern8: [['Branch embroidery', .48, .19], ['Trouser pleats', .56, .57], ['Sleeve drape', .8, .3]],
  modern1: [['High neckline', .49, .095], ['Cape drape', .32, .78], ['Waist opening', .49, .315]],
  modern4: [['Cropped hem', .48, .25], ['Draped waist', .52, .47], ['Cape sleeve', .27, .49]],
  modern5: [['Stand collar', .49, .11], ['Tonal brocade', .53, .39], ['Sleeve cuff', .925, .886]],
  modern6: [['Cropped bodice', .49, .19], ['Side panel', .76, .54], ['Waist pleats', .49, .4]],
  modern7: [['Embroidered bodice', .48, .21], ['Trouser pleats', .48, .54], ['Long sleeve', .83, .37]],
  modern9: [['Shoulder motif', .28, .085], ['Pleated waist', .51, .44], ['Bodice hem', .52, .32]],
  classic1: [['Gold floral embroidery', .59, .44], ['Pointed collar', .45, .11], ['Sleeve cuff', .925, .803]],
  classic2: [['Floral stitching', .51, .42], ['Collar', .48, .12], ['Front opening', .51, .61]],
  classic3: [['Embroidered panel', .56, .42], ['Placket', .53, .25], ['Pointed collar', .53, .1]],
  classic4: [['Front piping', .44, .42], ['Collar edge', .52, .12], ['Embroidered panel', .58, .47]],
  classic5: [['Black plume motif', .52, .57], ['Upper plume', .61, .22], ['Collar edge', .52, .11]],
  formal1: [['Lapel trim', .33, .28], ['Jacket front', .49, .60], ['Shoulder trim', .73, .097]],
  formal2: [['Silver lapel', .32, .26], ['Gathered front', .50, .59], ['Lapel edge', .77, .21]],
  formal4: [['Green shoulder panel', .68, .16], ['Argyle pattern', .50, .56], ['Lapel edge', .61, .23]],
  formal5: [['Gold braid', .54, .54], ['Upper trim', .64, .28], ['Lower braid', .6, .7]],
  creative1: [['Denim paneling', .42, .29], ['Diamond patchwork', .52, .73], ['Cropped hem', .39, .455]],
  creative2: [['Sculpted chest', .38, .29], ['Silver relief', .55, .68], ['Waist contour', .27, .71]],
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
const moodButtons = [...document.querySelectorAll('#stage-moods [data-mood]')];
const showcaseBtn = document.querySelector('#stage-showcase');
const freezeBtn = document.querySelector('#stage-freeze');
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
    loupe.style.left = '0px';
    loupe.style.top = '0px';
    loupe.style.right = 'auto';
    loupe.style.transform = `translate3d(${lx.toFixed(0)}px, ${ly.toFixed(0)}px, 0)`;
  } else {
    loupe.classList.remove('free-follow');
    loupe.style.left = '';
    loupe.style.top = '';
    loupe.style.right = '';
    loupe.style.transform = '';
    loupe.classList.toggle('opposite', u > 0.55);
  }
}

function inspect(mark) {
  if (inspected !== mark) {
    if (mark && !still.matches) {
      loupe.firstElementChild.animate(
        [{ transform: 'scale(.9)', opacity: .82 }, { transform: 'scale(1)', opacity: 1 }],
        { duration: 240, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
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
  spotTargetX = (u - 0.5) * 1.45;
  spotTargetY = (0.5 - v) * 1.45;
  if (!drag && !freezeMode) {
    const yawFocus = (u - 0.5) * -0.22;
    const pitchFocus = (v - 0.5) * 0.08;
    rotate(base + yawFocus, pitchFocus);
  }
  showLoupeAt(u, v, label);
}

function toggleDetail(mark) {
  pinned = pinned === mark ? null : mark;
  if (pinned) {
    macroMode = false;
    freeHover = false;
    if (Math.cos(base) < 0) turn(0);
  }
  inspect(pinned);
}

function preparePins(item) {
  pins.replaceChildren();
  options.replaceChildren();
  marks = features[item[0]].map(data => {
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

function compileProgram(gl, vsSource, fsSource) {
  const program = gl.createProgram();
  for (const [kind, source] of [[gl.VERTEX_SHADER, vsSource], [gl.FRAGMENT_SHADER, fsSource]]) {
    const shader = gl.createShader(kind);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program) || 'Mesh program unavailable');
  return program;
}

function buildGeometry(pixels, aspect, openShell, accessoryMode) {
  const nx = 128, ny = 160;
  const width = nx + 1;
  const height = ny + 1;
  const total = width * height;
  const fullLength = aspect < 0.63;
  const dx = (2 * aspect) / nx;
  const dy = 2 / ny;
  const diag = Math.hypot(dx, dy);

  const solidMask = new Uint8Array(total);
  for (let j = 1; j < ny; j++) {
    for (let i = 1; i < nx; i++) {
      const k = j * width + i;
      if (pixels[k * 4 + 3] >= 235) solidMask[k] = 1;
    }
  }

  const dist = new Float32Array(total);
  for (let j = 1; j < ny; j++) {
    for (let i = 1; i < nx; i++) {
      const k = j * width + i;
      if (!solidMask[k]) continue;
      dist[k] = Math.min(
        dist[k - 1] + dx,
        dist[k - width] + dy,
        dist[k - width - 1] + diag,
        dist[k - width + 1] + diag
      );
    }
  }
  for (let j = ny - 1; j >= 1; j--) {
    for (let i = nx - 1; i >= 1; i--) {
      const k = j * width + i;
      if (!solidMask[k]) continue;
      dist[k] = Math.min(
        dist[k],
        dist[k + 1] + dx,
        dist[k + width] + dy,
        dist[k + width + 1] + diag,
        dist[k + width - 1] + diag
      );
    }
  }

  // Two light smoothing passes inside the opaque core remove grid stair-stepping.
  let smoothDist = new Float32Array(dist);
  for (let pass = 0; pass < 2; pass++) {
    const next = new Float32Array(total);
    for (let j = 1; j < ny; j++) {
      for (let i = 1; i < nx; i++) {
        const k = j * width + i;
        if (!solidMask[k]) continue;
        next[k] = (
          smoothDist[k] * 4 +
          smoothDist[k - 1] + smoothDist[k + 1] +
          smoothDist[k - width] + smoothDist[k + width]
        ) * 0.125;
      }
    }
    smoothDist = next;
  }

  const zField = new Float32Array(total);
  const px = new Float32Array(total);
  const py = new Float32Array(total);
  for (let j = 0; j <= ny; j++) {
    const v = j / ny;
    const y = 1 - 2 * v;
    for (let i = 0; i <= nx; i++) {
      const u = i / nx;
      const k = j * width + i;
      px[k] = (u * 2 - 1) * aspect;
      py[k] = y;
      const d = smoothDist[k];
      if (d <= 0) {
        zField[k] = 0;
        continue;
      }
      if (accessoryMode) {
        const radius = aspect > 1.35 ? 0.105 : 0.125;
        const t = Math.min(1, d / radius);
        const s = t * t * (3 - 2 * t);
        zField[k] = radius * s;
      } else {
        const waist = fullLength ? 0.36 : 0.69;
        const waistCurve = Math.exp(-Math.pow((v - waist) / 0.14, 2));
        const chest = Math.exp(-Math.pow((v - waist * 0.48) / 0.19, 2));
        const baseRadius = openShell ? 0.115 : fullLength ? 0.165 : 0.195;
        const radius = baseRadius * (1 + 0.14 * chest - 0.18 * waistCurve);
        const t = Math.min(1, d / radius);
        const s = t * t * (3 - 2 * t);
        const pleat = 1 + 0.025 * s * Math.sin(u * 22 + v * 3.5);
        zField[k] = radius * s * pleat;
      }
    }
  }

  const normals = new Float32Array(total * 3);
  for (let j = 0; j <= ny; j++) {
    const jm = Math.max(0, j - 1), jp = Math.min(ny, j + 1);
    const spanY = (jp - jm) * dy || dy;
    for (let i = 0; i <= nx; i++) {
      const im = Math.max(0, i - 1), ip = Math.min(nx, i + 1);
      const spanX = (ip - im) * dx || dx;
      const k = j * width + i;
      const dzdx = (zField[j * width + ip] - zField[j * width + im]) / spanX;
      const dzdy = (zField[jm * width + i] - zField[jp * width + i]) / spanY;
      const nxv = -dzdx, nyv = -dzdy, nzv = 1;
      const len = Math.hypot(nxv, nyv, nzv) || 1;
      normals[k * 3] = nxv / len;
      normals[k * 3 + 1] = nyv / len;
      normals[k * 3 + 2] = nzv / len;
    }
  }

  const vertices = [];
  const pushVertex = (k, u, v) => {
    const n3 = k * 3;
    vertices.push(px[k], py[k], zField[k], normals[n3], normals[n3 + 1], normals[n3 + 2], u, v);
  };
  for (let j = 0; j < ny; j++) {
    const v0 = j / ny, v1 = (j + 1) / ny;
    for (let i = 0; i < nx; i++) {
      const k00 = j * width + i;
      const k10 = k00 + 1;
      const k01 = k00 + width;
      const k11 = k01 + 1;
      if (
        pixels[k00 * 4 + 3] <= 6 &&
        pixels[k10 * 4 + 3] <= 6 &&
        pixels[k01 * 4 + 3] <= 6 &&
        pixels[k11 * 4 + 3] <= 6
      ) continue;
      const u0 = i / nx, u1 = (i + 1) / nx;
      pushVertex(k00, u0, v0);
      pushVertex(k10, u1, v0);
      pushVertex(k01, u0, v1);
      pushVertex(k10, u1, v0);
      pushVertex(k11, u1, v1);
      pushVertex(k01, u0, v1);
    }
  }

  return {
    data: new Float32Array(vertices),
    count: vertices.length / 8,
    depthAt(u, v) {
      const i = Math.max(0, Math.min(nx, Math.round(u * nx)));
      const j = Math.max(0, Math.min(ny, Math.round(v * ny)));
      return zField[j * width + i];
    },
  };
}

function createRenderer(canvas, gl) {
  const program = compileProgram(gl, `
    attribute vec3 point;
    attribute vec3 normal;
    attribute vec2 uv;
    varying vec2 tex;
    varying vec3 vNorm, vPos;
    uniform vec2 turn, scale;
    uniform float side, rigid, floatOffset, restComp;
    void main() {
      float coreMask = smoothstep(.002, .055, point.z);
      float hem = smoothstep(.28, .96, uv.y) * coreMask;
      float breath = (1. - rigid) * hem * sin(turn.x) * .018 * sin(uv.y * 3.1 + uv.x * 3.8);
      float sx = point.x + breath;
      float sy = point.y;
      float sz = side * point.z;

      float cx = cos(turn.x), sxr = sin(turn.x);
      float cy = cos(turn.y), syr = sin(turn.y);

      float x1 = sx * cx + sz * sxr;
      float z1 = sz * cx - sx * sxr;
      float y2 = sy * cy - z1 * syr + floatOffset;
      float z2 = z1 * cy + sy * syr;

      float nsz = side * normal.z;
      float nx1 = normal.x * cx + nsz * sxr;
      float nz1 = nsz * cx - normal.x * sxr;
      float ny2 = normal.y * cy - nz1 * syr;
      float nz2 = nz1 * cy + normal.y * syr;

      float perspective = mix(3.8 / (3.8 - z2), 1., restComp);
      gl_Position = vec4(vec2(x1, y2) * scale * perspective, -z2 * .45, 1.);
      tex = uv;
      vPos = vec3(x1, y2, z2);
      vNorm = normalize(vec3(nx1, ny2, nz2));
    }`, `
    precision mediump float;
    varying vec2 tex;
    varying vec3 vNorm, vPos;
    uniform sampler2D fabric;
    uniform vec2 spotPos, texel;
    uniform float spotStrength, lightPhase, lining, metallic;
    uniform vec3 uKeyColor, uFillColor, uRimColor, uAmbient;
    void main() {
      vec4 c = texture2D(fabric, tex);
      if (c.a < .03) discard;

      // Protect semi-transparent WebP edges from bilinear darkening toward [0,0,0,0] neighbors.
      vec3 albedo = mix(min(vec3(1.), c.rgb / max(c.a, .62)), c.rgb, smoothstep(.45, .96, c.a));

      vec3 N = normalize(vNorm);
      if (!gl_FrontFacing) N = -N;
      vec3 V = vec3(0., 0., 1.);

      vec3 Lkey = normalize(vec3(.32 + spotPos.x * .45, .42 + spotPos.y * .32, .85));
      vec3 Lfill = normalize(vec3(-.58, -.16, .62));
      float wrapKey = clamp((dot(N, Lkey) + .52) / 1.52, 0., 1.);
      float wrapFill = clamp((dot(N, Lfill) + .45) / 1.45, 0., 1.);

      vec2 sp = vec2(spotPos.x * .72, spotPos.y * .90);
      float dSpot = length(vPos.xy - sp);
      float spotMask = exp(-dSpot * dSpot * 2.15) * (.35 + .65 * spotStrength);

      vec3 lit = albedo * (uAmbient + uKeyColor * (.64 + .32 * wrapKey) + uFillColor * (.24 + .28 * wrapFill));
      lit += albedo * uKeyColor * spotMask * (.08 + .12 * wrapKey);

      // Grazing Fresnel rim glow lifts silhouette edges subtly against the obsidian stage.
      float fresnel = pow(1. - clamp(dot(N, V), 0., 1.), 2.6);
      float sweep = .75 + .25 * sin(vPos.x * 2.1 + lightPhase);
      lit += uRimColor * fresnel * (metallic > .5 ? .22 : .13) * sweep * (.4 + .6 * albedo);

      // Embroidery & metallic shimmer: isolate textured relief contrast so flat cloth never blows out.
      vec3 cL = texture2D(fabric, tex - vec2(texel.x * 1.5, 0.)).rgb;
      vec3 cR = texture2D(fabric, tex + vec2(texel.x * 1.5, 0.)).rgb;
      vec3 cU = texture2D(fabric, tex - vec2(0., texel.y * 1.5)).rgb;
      vec3 cD = texture2D(fabric, tex + vec2(0., texel.y * 1.5)).rgb;
      float relief = clamp(length(cR - cL) + length(cD - cU), 0., 1.2);
      float detailMask = smoothstep(.07, .34, relief);
      vec3 H = normalize(Lkey + V);
      float spec = pow(max(dot(N, H), 0.), metallic > .5 ? 22. : 14.);
      float shimmer = spec * (metallic > .5 ? .26 : .15 * detailMask) * (.55 + .45 * spotMask);
      lit += uRimColor * shimmer;

      if (lining > .5 && !gl_FrontFacing) {
        vec2 local = (tex - vec2(.5, .46)) * vec2(1.9, 1.4);
        float curve = clamp(dot(local, local), 0., 1.);
        float brushed = .016 * sin(tex.y * 1280. + 5. * sin(tex.x * 7.));
        float value = .37 + .19 * curve - .075 * local.x + .04 * cos(tex.y * 15.) + brushed;
        lit = vec3(value * .98, value, value * 1.025) * (.86 + .16 * wrapKey);
      }

      // Soft luminance shoulder roll-off above 0.76 prevents highlight blowout on bright ivory barongs.
      float lum = dot(lit, vec3(.299, .587, .114));
      if (lum > .76) {
        float targetLum = .76 + (lum - .76) / (1. + (lum - .76) * 2.25);
        lit *= targetLum / max(lum, .0001);
      }

      gl_FragColor = vec4(clamp(lit, 0., 1.), c.a);
    }`);

  gl.useProgram(program);
  gl.enable(gl.DEPTH_TEST);
  gl.enable(gl.BLEND);
  gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  for (const [name, size, offset] of [['point', 3, 0], ['normal', 3, 12], ['uv', 2, 24]]) {
    const loc = gl.getAttribLocation(program, name);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 32, offset);
  }

  const textures = Array.from({ length: 2 }, () => {
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    for (const [key, value] of [
      [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
      [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
    ]) gl.texParameteri(gl.TEXTURE_2D, key, value);
    return texture;
  });

  const u = {
    turn: gl.getUniformLocation(program, 'turn'),
    scale: gl.getUniformLocation(program, 'scale'),
    side: gl.getUniformLocation(program, 'side'),
    rigid: gl.getUniformLocation(program, 'rigid'),
    floatOffset: gl.getUniformLocation(program, 'floatOffset'),
    restComp: gl.getUniformLocation(program, 'restComp'),
    spotPos: gl.getUniformLocation(program, 'spotPos'),
    texel: gl.getUniformLocation(program, 'texel'),
    spotStrength: gl.getUniformLocation(program, 'spotStrength'),
    lightPhase: gl.getUniformLocation(program, 'lightPhase'),
    lining: gl.getUniformLocation(program, 'lining'),
    metallic: gl.getUniformLocation(program, 'metallic'),
    keyColor: gl.getUniformLocation(program, 'uKeyColor'),
    fillColor: gl.getUniformLocation(program, 'uFillColor'),
    rimColor: gl.getUniformLocation(program, 'uRimColor'),
    ambient: gl.getUniformLocation(program, 'uAmbient'),
  };

  let count = 0, aspect = 1, openShell = false, accessoryMode = false;
  let texSize = [1 / 880, 1 / 1000];
  let depthAt = () => 0;

  return {
    getAspect() { return aspect; },
    set(image, back, opts = {}) {
      aspect = image.width / image.height;
      texSize = [1 / Math.max(1, image.width), 1 / Math.max(1, image.height)];
      openShell = image.src.endsWith('/creative2-form.webp');
      accessoryMode = Boolean(opts.accessory);

      const sample = document.createElement('canvas');
      sample.width = 129;
      sample.height = 161;
      const ctx = sample.getContext('2d');
      ctx.drawImage(image, 0, 0, 129, 161);
      const pixels = ctx.getImageData(0, 0, 129, 161).data;
      const geo = buildGeometry(pixels, aspect, openShell, accessoryMode);
      count = geo.count;
      depthAt = geo.depthAt;
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, geo.data, gl.STATIC_DRAW);

      for (const [i, source] of [image, back].entries()) {
        gl.bindTexture(gl.TEXTURE_2D, textures[i]);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      }
    },
    positionPins() {
      positionPins(aspect, depthAt);
    },
    draw(angleVal, pitchVal, yOffset = 0, { sx = 0, sy = 0, sStrength = 0.65, phase = 0, mood = 'atelier' } = {}) {
      const dpr = Math.min(devicePixelRatio || 1, 2);
      const w = Math.round(canvas.clientWidth * dpr), h = Math.round(canvas.clientHeight * dpr);
      if (!w || !h) return;
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      gl.viewport(0, 0, w, h);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      const zoom = Math.min(0.88, 0.88 * w / h / aspect) * userZoom;

      const m = MOODS[mood] || MOODS.atelier;
      const restMag = Math.abs(Math.sin(angleVal)) + Math.abs(pitchVal);
      const restComp = Math.max(0, 1 - restMag * 6);

      gl.uniform2f(u.scale, zoom * h / w, zoom);
      gl.uniform2f(u.turn, angleVal, pitchVal);
      gl.uniform1f(u.rigid, accessoryMode ? 1 : 0);
      gl.uniform1f(u.metallic, accessoryMode ? 1 : 0);
      gl.uniform1f(u.floatOffset, yOffset);
      gl.uniform1f(u.restComp, restComp);
      gl.uniform2f(u.spotPos, sx, sy);
      gl.uniform2f(u.texel, texSize[0], texSize[1]);
      gl.uniform1f(u.spotStrength, sStrength);
      gl.uniform1f(u.lightPhase, phase);
      gl.uniform3fv(u.keyColor, m.key);
      gl.uniform3fv(u.fillColor, m.fill);
      gl.uniform3fv(u.rimColor, m.rim);
      gl.uniform3fv(u.ambient, m.ambient);

      const order = Math.cos(angleVal) < 0 ? [0, 1] : [1, 0];
      for (const i of order) {
        const inside = openShell && i === 0;
        if (inside) gl.disable(gl.CULL_FACE); else gl.enable(gl.CULL_FACE);
        gl.uniform1f(u.lining, inside ? 1 : 0);
        gl.frontFace(i ? gl.CCW : gl.CW);
        gl.bindTexture(gl.TEXTURE_2D, textures[i]);
        gl.uniform1f(u.side, i ? -1 : 1);
        gl.drawArrays(gl.TRIANGLES, 0, count);
      }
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
      mood: currentMood,
    });
  } else if (frontPhoto?.naturalWidth) {
    positionPins(frontPhoto.naturalWidth / frontPhoto.naturalHeight, () => 0);
  }
  if (canvas.hidden) {
    const flip = !renderer && activeItem && Math.cos(base) < 0 ? -1 : 1;
    fallback.style.transform = userZoom > 1.005 || flip < 0 ? `scale(${flip * userZoom}, ${userZoom})` : '';
  }
  updateBackdropSpotlight(spotX, spotY, 0.35 + spotActive * 0.65);
}

function ensureLoop() {
  if (rafId) return;
  lastNow = performance.now();
  rafId = requestAnimationFrame(tick);
}

function damp(current, goal, lambda, dt) {
  return current + (goal - current) * (1 - Math.exp(-lambda * dt));
}

function tick(now) {
  rafId = 0;
  const dt = Math.min(0.05, Math.max(0.001, (now - (lastNow || now)) / 1000));
  lastNow = now;
  const t = (now - t0) / 1000;
  const reduce = still.matches;

  const showcasePaused = !showcaseMode || Boolean(drag) || hoveringStage || Boolean(pinned) || macroMode || targetZoom > 1.05;

  if (!freezeMode && !reduce && Math.abs(angVel) > 0.005 && !drag) {
    base += angVel * dt;
    target = base;
    angVel *= Math.exp(-5.5 * dt);
    const back = Math.cos(base) < 0;
    if (reverseBtn) reverseBtn.textContent = back ? 'View front' : 'View back';
  } else if (freezeMode || Math.abs(angVel) <= 0.005) {
    angVel = 0;
  }

  if (freezeMode) {
    floatY = 0;
    angVel = 0;
    angle = damp(angle, target, reduce ? 99 : 14, dt);
    pitch = damp(pitch, tilt, reduce ? 99 : 14, dt);
    spotActive = damp(spotActive, hoveringStage || pinned || macroMode ? 0.9 : 0.35, 9, dt);
  } else if (!reduce && renderer && !canvas.hidden && !drag && !hoveringStage && !pinned && !macroMode) {
    if (!showcasePaused) {
      base += 0.36 * dt;
      target = base;
      const back = Math.cos(base) < 0;
      if (reverseBtn) reverseBtn.textContent = back ? 'View front' : 'View back';
      floatY = damp(floatY, Math.sin(t * 0.9) * (isAccessoryItem(activeItem) ? 0.015 : 0.006), 6, dt);
      angle = damp(angle, target, 10, dt);
      pitch = damp(pitch, devTiltY, 8, dt);
      spotTargetX = Math.sin(t * 0.7) * 0.45;
      spotTargetY = 0.14 + Math.cos(t * 0.45) * 0.2;
      spotActive = damp(spotActive, 0.52, 5, dt);
    } else if (isAccessoryItem(activeItem)) {
      const wantA = base + Math.sin(t * 0.72) * 0.38 + devTiltX;
      const wantP = Math.sin(t * 0.48) * 0.08 + devTiltY;
      floatY = damp(floatY, Math.sin(t * 1.15) * 0.018, 8, dt);
      angle = damp(angle, wantA, 6, dt);
      pitch = damp(pitch, wantP, 6, dt);
      spotTargetX = Math.sin(t * 0.85) * 0.55;
      spotTargetY = Math.cos(t * 0.55) * 0.25;
      spotActive = damp(spotActive, 0.55, 5, dt);
    } else {
      // Weightless atelier breathing float with natural silhouette repose.
      const wantA = base + Math.sin(t * 0.52) * 0.10 + devTiltX;
      const wantP = Math.sin(t * 0.38) * 0.025 + devTiltY;
      floatY = damp(floatY, Math.sin(t * 0.85) * 0.0085, 6, dt);
      angle = damp(angle, wantA, 5.2, dt);
      pitch = damp(pitch, wantP, 5.2, dt);
      spotTargetX = Math.sin(t * 0.6) * 0.48;
      spotTargetY = 0.15 + Math.cos(t * 0.42) * 0.22;
      spotActive = damp(spotActive, 0.44, 4.5, dt);
    }
  } else {
    angle = damp(angle, target + (drag ? 0 : devTiltX), reduce ? 99 : 13, dt);
    pitch = damp(pitch, tilt + (drag ? 0 : devTiltY), reduce ? 99 : 13, dt);
    floatY = damp(floatY, 0, 10, dt);
    const wantSpot = hoveringStage || pinned || macroMode ? 1 : 0.25;
    spotActive = damp(spotActive, wantSpot, 8, dt);
  }

  spotX = damp(spotX, spotTargetX, 10, dt);
  spotY = damp(spotY, spotTargetY, 10, dt);
  userZoom = damp(userZoom, targetZoom, reduce ? 99 : 14, dt);
  drawStage(now);

  const moving = !freezeMode && !reduce && renderer && !canvas.hidden;
  const settling =
    Math.abs(angVel) > 0.005 ||
    Math.abs(target - angle) + Math.abs(tilt - pitch) + Math.abs(spotTargetX - spotX) + Math.abs(targetZoom - userZoom) + Math.abs(floatY) > 0.0015;
  if (moving || settling) {
    rafId = requestAnimationFrame(tick);
  }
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
  rotate(base, targetTilt);
  const back = Math.cos(base) < 0;
  reverseBtn.textContent = back ? 'View front' : 'View back';
  if (!renderer && activeItem) {
    fallback.src = 'assets/' + activeItem[0] + (back ? '-reverse.webp' : '-form.webp');
    fallback.style.scale = back ? '-1 1' : '1';
    fallback.alt = activeItem[1] + (back ? ' rear view' : ' front view');
  }
}

function setMood(mood) {
  if (!MOODS[mood]) return;
  currentMood = mood;
  stage.dataset.mood = mood;
  for (const btn of moodButtons) {
    btn.setAttribute('aria-pressed', String(btn.dataset.mood === mood));
  }
  drawStage();
  redrawActiveCard();
}

function syncMotionButtons() {
  if (showcaseBtn) showcaseBtn.setAttribute('aria-pressed', String(showcaseMode));
  if (freezeBtn) freezeBtn.setAttribute('aria-pressed', String(freezeMode));
  stage.classList.toggle('is-frozen', freezeMode);
  stage.classList.toggle('is-showcasing', showcaseMode);
}

for (const btn of moodButtons) {
  btn.onclick = () => setMood(btn.dataset.mood);
}
if (showcaseBtn) {
  showcaseBtn.onclick = () => {
    showcaseMode = !showcaseMode;
    if (showcaseMode) freezeMode = false;
    syncMotionButtons();
    ensureLoop();
  };
}
if (freezeBtn) {
  freezeBtn.onclick = () => {
    freezeMode = !freezeMode;
    if (freezeMode) {
      showcaseMode = false;
      angVel = 0;
      floatY = 0;
      target = angle;
      base = angle;
      tilt = pitch;
    }
    syncMotionButtons();
    drawStage();
    ensureLoop();
  };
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
  angVel = 0;
  pointerStart = { id: e.pointerId, x: e.clientX, y: e.clientY, type: e.pointerType, moved: false };
  drag = { id: e.pointerId, x: e.clientX, lastX: e.clientX, lastT: performance.now(), base };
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
    const now = performance.now();
    const dt = Math.max(0.004, (now - drag.lastT) / 1000);
    const deltaAng = (e.clientX - drag.lastX) * Math.PI * 2 / stage.clientWidth;
    angVel = Math.max(-6, Math.min(6, (deltaAng / dt) * 0.55));
    drag.lastX = e.clientX;
    drag.lastT = now;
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
      if (!still.matches && !freezeMode) {
        targetTilt = -ny * 0.05;
        rotate(base + nx * 0.14, targetTilt);
      }
      return;
    }
    if (!still.matches && !freezeMode) {
      targetTilt = -ny * 0.095;
      rotate(base + nx * 0.34, targetTilt);
    }
  }
};

function releaseDrag(e) {
  if (e && pointerStart?.id === e.pointerId && !pointerStart.moved && pointerStart.type === 'mouse' && !e.target?.closest?.('button, .fabric-pin, #stage-zoom-pill')) {
    zoomArmed = !zoomArmed;
    angVel = 0;
    syncZoomUi();
  }
  if (drag && performance.now() - drag.lastT > 70) {
    angVel = 0;
  }
  if (!e || pointerStart?.id === e.pointerId) pointerStart = null;
  drag = null;
  ensureLoop();
}
stage.onpointerup = releaseDrag;
stage.onlostpointercapture = releaseDrag;
stage.onpointerleave = () => {
  hoveringStage = false;
  freeHover = false;
  targetTilt = 0;
  if (!pinned) loupe.hidden = true;
  if (!drag && !freezeMode) rotate(base, 0);
};

if (matchMedia('(pointer: coarse)').matches && 'DeviceOrientationEvent' in window && typeof DeviceOrientationEvent.requestPermission !== 'function') {
  window.addEventListener('deviceorientation', e => {
    if (still.matches || freezeMode || drag || e.gamma == null || e.beta == null) return;
    devTiltX = Math.max(-0.14, Math.min(0.14, (e.gamma / 45) * 0.14));
    devTiltY = Math.max(-0.06, Math.min(0.06, ((e.beta - 40) / 45) * 0.06));
    ensureLoop();
  }, { passive: true });
}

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
    angVel = 0;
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
  angVel = 0;
  turn((Math.round(base / Math.PI) + 1) * Math.PI);
};
document.querySelector('#left').onclick = () => {
  angVel = 0;
  turn(base - Math.PI / 4);
};
document.querySelector('#right').onclick = () => {
  angVel = 0;
  turn(base + Math.PI / 4);
};

stage.onkeydown = e => {
  if (['ArrowRight', 'ArrowLeft'].includes(e.key)) {
    e.preventDefault();
    angVel = 0;
    turn(base + (e.key === 'ArrowRight' ? 1 : -1) * Math.PI / 4);
  }
};

async function loadForm(item) {
  return Promise.all(['-form.webp', '-reverse.webp'].map(async suffix => {
    const im = new Image();
    im.src = 'assets/' + item[0] + suffix;
    await im.decode();
    return im;
  }));
}

new ResizeObserver(() => drawStage()).observe(stage);

export function showModel(item) {
  activeItem = item;
  const [id, name, type] = item;
  const token = ++version;
  const url = 'assets/' + id + '-form.webp';
  const accessory = isAccessoryItem(item);

  document.querySelector('#stageName').textContent = name;
  document.querySelector('#stageType').textContent = type;
  magnify.textContent = 'Fabric detail';
  reverseBtn.hidden = false;
  stage.dataset.viewMode = '360';
  stage.dataset.mood = currentMood;
  stage.setAttribute('aria-label', 'Interactive 3D showcase. Drag horizontally or use arrow keys to rotate 360 degrees.');

  base = 0; angle = 0; pitch = 0; target = 0; tilt = 0; targetTilt = 0; floatY = 0; angVel = 0;
  userZoom = 1; targetZoom = 1; zoomArmed = false; syncZoomUi();
  turn(0);

  document.querySelector('#view-note').textContent = accessory
    ? 'Animated in 3D · Drag to rotate, move cursor to aim the studio light, or inspect Fabric detail.'
    : id === 'creative2'
      ? 'Drag 360° or click View back to see the black ribbon tied across the open back.'
      : item[5]
        ? 'Real front and back photos · Drag 360°, switch studio lighting, or inspect Fabric detail.'
        : 'Drag to rotate, click garment then scroll to zoom, or try Showcase and Moods above.';

  frontPhoto = new Image();
  frontPhoto.src = url;
  frontPhoto.onload = () => {
    if (token !== version) return;
    drawStage();
    if (inspected) inspect(inspected);
  };
  preparePins(item);
  pins.hidden = true;
  fallback.src = url;
  fallback.alt = name;
  fallback.hidden = false;
  canvas.hidden = true;

  if (renderer) {
    loadForm(item).then(images => {
      if (token !== version) return;
      renderer.set(images[0], images[1], { accessory });
      canvas.hidden = false;
      fallback.hidden = true;
      drawStage();
      ensureLoop();
    }).catch(() => {});
  }
}

// Live WebGL 3D hover on desktop + tap/long-press on mobile wardrobe cards
let cardCanvas, cardRenderer, hovered, hoverVersion = 0, cardRaf = 0, lastCardDraw = null;

function ensureCardRenderer() {
  if (cardRenderer) return true;
  cardCanvas = document.createElement('canvas');
  cardCanvas.setAttribute('aria-hidden', 'true');
  const context = cardCanvas.getContext('webgl', { alpha: true, antialias: true, premultipliedAlpha: false });
  if (!context) return false;
  cardRenderer = createRenderer(cardCanvas, context);
  return true;
}

function redrawActiveCard() {
  if (!hovered || !cardRenderer || cardCanvas?.parentElement !== hovered || !lastCardDraw) return;
  cardRenderer.draw(lastCardDraw.ax, lastCardDraw.ay, 0, {
    sx: lastCardDraw.sx,
    sy: lastCardDraw.sy,
    sStrength: lastCardDraw.sStrength,
    phase: lastCardDraw.phase,
    mood: currentMood,
  });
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
      lastCardDraw = { ax: nx * 0.62, ay: -ny * 0.12, sx: nx, sy: ny, sStrength: 1.15, phase: t * 0.7 };
      cardRenderer.draw(lastCardDraw.ax, lastCardDraw.ay, 0, { ...lastCardDraw, mood: currentMood });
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
      lastCardDraw = { ax: 0, ay: 0, sx: 0, sy: 0.1, sStrength: 0.85, phase: 0 };
      cardRenderer.draw(0, 0, 0, { ...lastCardDraw, mood: currentMood });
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
    lastCardDraw = { ax: nx * 0.62, ay: -ny * 0.12, sx: nx, sy: ny, sStrength: 1.15, phase: 0 };
    cardRenderer.draw(lastCardDraw.ax, lastCardDraw.ay, 0, { ...lastCardDraw, mood: currentMood });
  };

  const endTouch = e => {
    if (e.pointerType === 'mouse') return;
    clearTimeout(pressTimer);
    if (touchStart?.id === e.pointerId && !touchStart.moved && !longPressed) {
      startTouchCardSpin(surface, item);
    }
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
  lastCardDraw = null;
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
    if (Math.cos(base) < 0) turn(0);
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
