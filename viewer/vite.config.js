import { defineConfig } from 'vite';

function linearLive2D() {
  const NAMES = ['fragmentShaderSrcPremultipliedAlpha', 'fragmentShaderSrcMaskPremultipliedAlpha', 'fragmentShaderSrcMaskInvertedPremultipliedAlpha'];
  const LIN = 'vec4 l2dLin(vec4 c){if(c.a<=0.0)return c;vec3 s=clamp(c.rgb/c.a,0.0,1.0);'
    + 'vec3 l=mix(s/12.92,pow((s+0.055)/1.055,vec3(2.4)),step(0.04045,s));return vec4(l*c.a,c.a);}';
  return {
    name: 'linear-live2d',
    transform(code, id) {
      if (!/pixi-live2d-display[\\/]dist[\\/]cubism4\.es\.js$/.test(id)) return null;
      let out = code, n = 0;
      for (const name of NAMES) {
        const re = new RegExp(`const ${name} = ("(?:[^"\\\\]|\\\\.)*");`);
        const m = re.exec(out);
        if (!m) continue;
        const src = JSON.parse(m[1]);
        const lin = src.replace(/precision mediump float;/, `precision mediump float;${LIN}`)
          .replace(/texture2D\(s_texture0\s*,\s*v_texCoord\)/g, 'l2dLin(texture2D(s_texture0, v_texCoord))');
        out = out.replace(m[0], `const ${name} = globalThis.__L2D_LINEAR ? ${JSON.stringify(lin)} : ${m[1]};`);
        n++;
      }
      if (n !== NAMES.length) this.warn(`linear-live2d: patched ${n} of ${NAMES.length} shaders`);
      return { code: out, map: null };
    },
  };
}

export default defineConfig({ plugins: [linearLive2D()], build: { copyPublicDir: false } });
