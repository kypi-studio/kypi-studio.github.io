// Vẽ quả địa cầu bằng WebGL2: ảnh nền toàn cầu + các ô ảnh chi tiết nạp theo vùng nhìn.
import { RAD, FOCAL, CENTER_Y, dot, norm, latLon, clamp } from './geo.js';

const COLS = 16, ROWS = 8, TILE = 1358, GUT = 4, SPAN = 1350;
const TILE_TEXEL = 2 * Math.PI / (COLS * SPAN);

const VS = `#version 300 es
in vec2 p; void main(){ gl_Position = vec4(p,0.,1.); }`;
const FS = `#version 300 es
precision highp float; precision highp sampler2DArray; precision highp usampler2D;
uniform vec2 size; uniform vec3 R,U,N; uniform float d,F,cy;
uniform sampler2D base; uniform sampler2DArray tiles; uniform usampler2D index;
out vec4 o;
const float PI = 3.14159265359;
float hash(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
vec3 tile(vec2 uv, out float a){
  vec2 g = vec2(fract(uv.x)*${COLS}., clamp(uv.y,0.,.999999)*${ROWS}.);
  uvec4 e = texelFetch(index, ivec2(g), 0);
  a = float(e.g)/255.;
  if (e.r == 0u) { a = 0.; return vec3(0.); }
  vec2 t = (fract(g)*${SPAN}. + ${GUT}.)/${TILE}.;
  return texture(tiles, vec3(t, float(e.r-1u))).rgb;
}
void main(){
  vec2 px = vec2(gl_FragCoord.x - size.x*.5, gl_FragCoord.y - size.y*(1.-cy));
  vec3 D = normalize(-N*F + R*px.x + U*px.y), O = N*d;
  float b = dot(O,D), c = d*d-1., disc = b*b-c;
  vec2 q = px/size.y;
  vec3 sky = mix(vec3(.012,.035,.10), vec3(.004,.010,.035), smoothstep(0.,.75,length(q)));
  vec2 cell = floor(gl_FragCoord.xy/size.y*90.), f = fract(gl_FragCoord.xy/size.y*90.)-.5;
  float s = hash(cell);
  sky += vec3(.7,.82,1.)*smoothstep(.975,1.,s)*smoothstep(.16,.0,length(f+.3*vec2(hash(cell+7.)-.5,hash(cell+3.)-.5)))*.7;
  float miss = sqrt(max(0., dot(O,O)-b*b));
  float halo = exp(-max(0.,miss-1.)*24.)*.75 + exp(-max(0.,miss-1.)*190.)*.8;
  vec3 outside = sky + vec3(.16,.50,1.)*halo;
  if (disc <= 0. || b > 0.) { o = vec4(outside,1.); return; }
  float t = -b - sqrt(disc);
  vec3 P = normalize(O + D*t);
  vec2 uv = vec2(atan(P.y,P.x)/(2.*PI)+.5, .5-asin(clamp(P.z,-1.,1.))/PI);
  float foot = t/F;
  float lod = max(0., log2(foot*4096./(2.*PI)));
  vec3 col = textureLod(base, uv, lod).rgb;
  float ratio = foot/${TILE_TEXEL.toExponential(6)};
  float k = 1.-smoothstep(2.2,3.6,ratio);
  if (k > 0.) {
    float a; vec3 h = tile(uv,a);
    if (a > 0. && ratio > .9) {
      float e = foot*.25, lx = e/(2.*PI*max(.15,sqrt(max(0.,1.-P.z*P.z)))), ly = e/PI, z;
      vec3 m = vec3(0.); float w = 0.;
      for (int i=0;i<4;i++){ vec2 j = vec2(i&1,i>>1)*2.-1.; vec3 v = tile(uv+j*vec2(lx,ly),z); if (z>0.){ m+=v; w+=1.; } }
      if (w > 0.) h = m/w;
    }
    col = mix(col, h, a*k);
  }
  // Chỉnh màu: biển xanh hơn, đất đậm hơn.
  float sea = smoothstep(.0,.10, col.b-max(col.r,col.g)*1.02);
  col = mix(pow(col, vec3(.90))*vec3(1.02,1.02,.96), col*vec3(.95,1.32,1.02)+vec3(.012,.035,.05), sea);
  float lum = dot(col, vec3(.3,.59,.11));
  col = mix(vec3(lum), col, mix(1.1,.86,sea));
  float face = clamp(dot(P,-D),0.,1.), far = smoothstep(.35,2.2,d-1.);
  col *= mix(1., mix(.45,1.06,pow(face,.55)), far);
  col += vec3(.16,.50,1.)*pow(1.-face,3.2)*.95*far;
  float edge = clamp(disc*F/(d*2.5), 0., 1.);
  o = vec4(mix(outside, col, edge), 1.);
}`;

const loadImage = url => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('Không tải được ' + url)); i.src = url; });

export class Globe {
  constructor() {
    this.canvas = document.createElement('canvas');
    const gl = this.gl = this.canvas.getContext('webgl2', { alpha: false, antialias: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error('Trình duyệt này không hỗ trợ WebGL 2 nên không vẽ được bản đồ.');
    this.slots = new Map(); // "x_y" -> {layer, ready, since, used}
    this.max = (navigator.deviceMemory && navigator.deviceMemory <= 4) || /iPhone|iPad|Android/i.test(navigator.userAgent) ? 12 : 20;
    this.tick = 0;
    this.onTile = () => {};
    this.lost = false;
    this.canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); this.lost = true; });
    this.canvas.addEventListener('webglcontextrestored', () => { this.lost = false; this.slots.clear(); this.setup(); this.onTile(); });
  }

  async init() { this.baseImage = await loadImage('assets/earth.jpg'); this.setup(); }

  setup() {
    const gl = this.gl, sh = (type, src) => {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    const pr = gl.createProgram();
    gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(pr); gl.useProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(pr));
    this.u = Object.fromEntries(['size', 'R', 'U', 'N', 'd', 'F', 'cy', 'base', 'tiles', 'index'].map(n => [n, gl.getUniformLocation(pr, n)]));
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, this.baseImage);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    gl.activeTexture(gl.TEXTURE1); this.tileTex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.tileTex);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGBA8, TILE, TILE, this.max);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, k, v);

    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.uniform1i(this.u.base, 0); gl.uniform1i(this.u.tiles, 1); gl.uniform1i(this.u.index, 2);
  }

  // Các ô ảnh cần cho khung nhìn này, ô gần tâm đứng trước.
  needed(pose, W, H) {
    const d = 1 + pose.h, F = FOCAL * H, seen = new Map();
    if (pose.h / F / TILE_TEXEL > 3.6) return [];
    for (let j = 0; j <= 16; j++) for (let i = 0; i <= 10; i++) {
      const x = (i / 10 - .5) * W * 1.04, y = (CENTER_Y - j / 16) * H * 1.02;
      const D = norm([0, 1, 2].map(k => -pose.n[k] * F + pose.r[k] * x + pose.u[k] * y));
      const O = pose.n.map(v => v * d), b = dot(O, D), disc = b * b - d * d + 1;
      if (disc <= 0) continue;
      const t = -b - Math.sqrt(disc);
      if (t / F / TILE_TEXEL > 3.6) continue;
      const [lat, lon] = latLon(norm(O.map((v, k) => v + D[k] * t)));
      const key = Math.floor(((lon + 180) % 360) / 22.5) + '_' + clamp(Math.floor((90 - lat) / 22.5), 0, 7), r = x * x + y * y;
      if (!seen.has(key) || seen.get(key) > r) seen.set(key, r);
    }
    return [...seen].sort((a, b) => a[1] - b[1]).slice(0, this.max).map(e => e[0]);
  }

  request(keys) {
    this.tick++;
    for (const k of keys) { const s = this.slots.get(k); if (s) s.used = this.tick; }
    return Promise.all(keys.map(k => {
      const old = this.slots.get(k);
      if (old) return old.promise;
      let layer;
      if (this.slots.size < this.max) { const used = new Set([...this.slots.values()].map(s => s.layer)); layer = 0; while (used.has(layer)) layer++; }
      else {
        let victim = null;
        for (const [key, s] of this.slots) if (s.used < this.tick && (!victim || s.used < victim[1].used)) victim = [key, s];
        if (!victim) return null;
        layer = victim[1].layer; this.slots.delete(victim[0]);
      }
      const slot = { layer, ready: false, used: this.tick, since: 0 };
      this.slots.set(k, slot);
      slot.promise = loadImage(`assets/tiles/${k}.jpg`).then(img => {
        if (this.slots.get(k) !== slot || this.lost) return;
        const gl = this.gl;
        gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.tileTex);
        gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, layer, TILE, TILE, 1, gl.RGBA, gl.UNSIGNED_BYTE, img);
        slot.ready = true; slot.since = performance.now(); this.onTile();
      }).catch(() => { if (this.slots.get(k) === slot) this.slots.delete(k); });
      return slot.promise;
    }));
  }

  draw(pose, W, H, instant) {
    const gl = this.gl;
    if (this.lost) return this.canvas;
    if (this.canvas.width !== W || this.canvas.height !== H) { this.canvas.width = W; this.canvas.height = H; }
    gl.viewport(0, 0, W, H);
    const idx = new Uint8Array(COLS * ROWS * 2), now = performance.now();
    this.fading = false;
    for (const [k, s] of this.slots) if (s.ready) {
      const [x, y] = k.split('_').map(Number), a = instant ? 1 : clamp((now - s.since) / 220);
      if (a < 1) this.fading = true;
      idx[(y * COLS + x) * 2] = s.layer + 1; idx[(y * COLS + x) * 2 + 1] = Math.round(a * 255);
    }
    gl.activeTexture(gl.TEXTURE2);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8UI, COLS, ROWS, 0, gl.RG_INTEGER, gl.UNSIGNED_BYTE, idx);
    gl.uniform2f(this.u.size, W, H); gl.uniform3fv(this.u.R, pose.r); gl.uniform3fv(this.u.U, pose.u); gl.uniform3fv(this.u.N, pose.n);
    gl.uniform1f(this.u.d, 1 + pose.h); gl.uniform1f(this.u.F, FOCAL * H); gl.uniform1f(this.u.cy, CENTER_Y);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return this.canvas;
  }
}
