import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Lensflare, LensflareElement } from 'three/addons/objects/Lensflare.js';

// =====================================================================
// Camera effects, like a real sports camera:
//  - glow around bright things (sun, foam, spray)
//  - speed blur toward the edges when you go fast
//  - vignette, a little film grain and warm, punchy colours
//  - a lens flare from the sun
// =====================================================================

const CameraShader = {
  uniforms: { tDiffuse: { value: null }, speed: { value: 0 }, time: { value: 0 }, warm: { value: 0.06 }, sat: { value: 1.12 }, contrast: { value: 1.08 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float speed, time, warm, sat, contrast; varying vec2 vUv;
    float rnd(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233)) + time) * 43758.5453); }
    void main(){
      vec2 c = vUv - 0.5; float d = length(c);
      // speed blur: sample toward the centre, stronger at the edges
      vec4 col = vec4(0.0); float k = speed * smoothstep(0.15, 0.75, d) * 0.06;
      for (int i = 0; i < 5; i++) { col += texture2D(tDiffuse, vUv - c * k * float(i) / 4.0); }
      col /= 5.0;
      // colour grade
      vec3 g = col.rgb;
      float l = dot(g, vec3(0.299, 0.587, 0.114));
      g = mix(vec3(l), g, sat);
      g = (g - 0.5) * contrast + 0.5;
      g += vec3(warm, warm * 0.4, -warm * 0.5) * (1.0 - l);
      // vignette + grain
      g *= mix(1.0, smoothstep(0.85, 0.25, d), 0.45);
      g += (rnd(vUv * 731.0) - 0.5) * 0.025;
      gl_FragColor = vec4(clamp(g, 0.0, 1.0), col.a);
    }`
};

export function makeFX(renderer, scene, cam, { bloom = 0.35, threshold = 0.85 } = {}) {
  const size = renderer.getSize(new THREE.Vector2());
  const composer = new EffectComposer(renderer);
  composer.setPixelRatio(Math.min(1.25, devicePixelRatio));
  composer.addPass(new RenderPass(scene, cam));
  const bl = new UnrealBloomPass(new THREE.Vector2(size.x / 3, size.y / 3), bloom, 0.5, threshold);
  composer.addPass(bl);
  const out = new OutputPass(); composer.addPass(out);
  const camPass = new ShaderPass(CameraShader); composer.addPass(camPass);
  composer.setSize(size.x, size.y);
  return {
    composer,
    setSize(w, h) { composer.setSize(w, h); bl.resolution.set(w / 3, h / 3); },
    render(dt, speedK = 0) { camPass.uniforms.speed.value += (speedK - camPass.uniforms.speed.value) * Math.min(1, dt * 3); camPass.uniforms.time.value = (camPass.uniforms.time.value + dt) % 100; composer.render(dt); }
  };
}

// a sun with a lens flare; call update() each frame to keep it far away in the sun's direction
export function makeSunFlare(scene, dir = new THREE.Vector3(-0.4, 0.55, -0.75)) {
  const L = new THREE.TextureLoader();
  const t0 = L.load(new URL('../tex/flare0.png', import.meta.url).href), t3 = L.load(new URL('../tex/flare3.png', import.meta.url).href);
  const light = new THREE.PointLight(0xffffff, 0, 1);
  const f = new Lensflare();
  f.addElement(new LensflareElement(t0, 380, 0, new THREE.Color(0xfff1d6)));
  f.addElement(new LensflareElement(t3, 50, 0.6));
  f.addElement(new LensflareElement(t3, 70, 0.7));
  f.addElement(new LensflareElement(t3, 110, 0.9));
  f.addElement(new LensflareElement(t3, 60, 1));
  light.add(f); scene.add(light);
  dir = dir.clone().normalize();
  return { update(cam) { light.position.copy(cam.position).addScaledVector(dir, 400); } };
}

// real photo-like textures shipped with the game
const cache = {};
export function tex(name, repeat = [1, 1], color = true) {
  const key = name + repeat.join(',');
  if (cache[key]) return cache[key];
  const t = new THREE.TextureLoader().load(new URL('../tex/' + name, import.meta.url).href);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); t.anisotropy = 8;
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  return cache[key] = t;
}
