// The block shader, and one material per texture.
import * as THREE from "three";
import { texturePath } from "./blocks";

// The current Minecraft Wiki water strip has 32 stacked 16px frames.
export const WATER_FRAMES = 32;

const VERTEX = `
  attribute vec3 tint; attribute vec3 light;
  varying vec2 vUv; varying vec3 vTint; varying vec3 vLight; varying float vAway;
  void main() {
    vUv = uv; vTint = tint; vLight = light;
    vec4 view = modelViewMatrix * vec4(position, 1.0);
    vAway = length(view.xyz);
    gl_Position = projectionMatrix * view;
  }`;
const FRAGMENT = `
  uniform sampler2D map; uniform vec3 sky; uniform float alpha; uniform vec2 frame;
  uniform vec3 haze; uniform float reach;
  varying vec2 vUv; varying vec3 vTint; varying vec3 vLight; varying float vAway;
  void main() {
    vec4 texel = texture2D(map, vec2(vUv.x, (vUv.y + frame.x) * frame.y));
    if (texel.a < 0.5) discard;
    vec3 lamp = vec3(1.0, 0.82, 0.55) * vLight.z;
    vec3 lit = max(sky * vLight.y, lamp) * vLight.x;
    vec3 color = min(texel.rgb * vTint * lit, 1.0);
    gl_FragColor = vec4(mix(color, haze, smoothstep(reach * 0.6, reach, vAway)), alpha);
    #include <colorspace_fragment>
  }`;

export interface Atmosphere {
  sky: { value: THREE.Color };
  /// Colour and distance at which things fade out. Nothing fades by default.
  haze?: { value: THREE.Color };
  reach?: { value: number };
}

const SEE_THROUGH = /(_leaves|_trapdoor|_door_top|_door_bottom)$/;
const PLANES = ["torch", "poppy", "dandelion", "grass", "glass"];

export function loadMaterials(names: Iterable<string>, atmosphere: Atmosphere) {
  const haze = atmosphere.haze ?? { value: new THREE.Color() };
  const reach = atmosphere.reach ?? { value: 1e9 };
  const materials = new Map<string, THREE.ShaderMaterial>();
  const averages = new Map<string, THREE.Color>();
  const loader = new THREE.TextureLoader();
  const loaded = Promise.all(
    [...new Set(names)].map(async (name) => {
      const texture = await loader.loadAsync(texturePath(name));
      texture.magFilter = THREE.NearestFilter;
      texture.minFilter = THREE.NearestMipmapLinearFilter;
      texture.colorSpace = THREE.SRGBColorSpace;
      const liquid = name === "water_still";
      if (liquid) texture.minFilter = THREE.NearestFilter;
      materials.set(
        name,
        new THREE.ShaderMaterial({
          vertexShader: VERTEX,
          fragmentShader: FRAGMENT,
          uniforms: {
            map: { value: texture },
            sky: atmosphere.sky,
            haze,
            reach,
            alpha: { value: liquid ? 0.82 : 1 },
            frame: { value: new THREE.Vector2(0, liquid ? 1 / WATER_FRAMES : 1) },
          },
          transparent: liquid,
          side: SEE_THROUGH.test(name) || PLANES.includes(name) ? THREE.DoubleSide : THREE.FrontSide,
        })
      );
      averages.set(name, averageColor(texture.image as HTMLImageElement));
    })
  );
  const dispose = () => {
    for (const material of materials.values()) {
      material.uniforms.map.value.dispose();
      material.dispose();
    }
  };
  return { materials, averages, loaded, dispose, haze, reach };
}

function averageColor(image: HTMLImageElement): THREE.Color {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 16;
  const context = canvas.getContext("2d");
  if (!context) return new THREE.Color(0.5, 0.5, 0.5);
  context.drawImage(image, 0, 0, 16, 16, 0, 0, 16, 16);
  const { data } = context.getImageData(0, 0, 16, 16);
  const sum = [0, 0, 0];
  let count = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    for (let c = 0; c < 3; c++) sum[c] += data[i + c];
    count++;
  }
  const [r, g, b] = sum.map((s) => s / Math.max(1, count) / 255);
  return new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);
}
