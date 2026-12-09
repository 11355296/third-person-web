import * as THREE from 'three'

/**
 * FleckPlayer - 把 fleck 点云数据渲染成 Three.js 角色（Surface Fleck 风格）
 * 数据：public/models/character/girl-fleck.bin（82866 点 × 28 字节）
 * 骨骼：绑定 girl.glb 的骨骼（AnimationMixer 驱动）
 */
export default class FleckPlayer {
  constructor({ url, skeleton, size = 0.032 }) {
    this.url = url
    this.skeleton = skeleton
    this.size = size
    this.mesh = null
    this.boneTexture = null
    this._boneData = null
  }

  async load() {
    const res = await fetch(this.url)
    const buf = await res.arrayBuffer()
    const raw = new Uint8Array(buf)
    const count = raw.length / 28

    // 实例属性（每点）
    const centers = new Float32Array(count * 3)
    const bones = new Uint8Array(count * 4)
    const weights = new Uint8Array(count * 4) // normalized
    const colors = new Uint8Array(count * 3)
    const scales = new Float32Array(count)

    const dv = new DataView(buf)
    for (let i = 0; i < count; i++) {
      const o = i * 28
      centers[i * 3] = dv.getFloat32(o, true)
      centers[i * 3 + 1] = dv.getFloat32(o + 4, true)
      centers[i * 3 + 2] = dv.getFloat32(o + 8, true)
      for (let k = 0; k < 4; k++) {
        bones[i * 4 + k] = raw[o + 12 + k]
        weights[i * 4 + k] = raw[o + 16 + k]
      }
      colors[i * 3] = raw[o + 20]
      colors[i * 3 + 1] = raw[o + 21]
      colors[i * 3 + 2] = raw[o + 22]
      scales[i] = dv.getFloat32(o + 24, true)
    }

    // 单位方片（4 顶点 + 6 索引）
    const geom = new THREE.InstancedBufferGeometry()
    geom.instanceCount = count
    geom.setAttribute('aCorner', new THREE.BufferAttribute(new Float32Array([
      -0.5, -0.5, 0.5, -0.5, 0.5, 0.5, -0.5, 0.5,
    ]), 2))
    geom.setIndex([0, 1, 2, 0, 2, 3])
    geom.setAttribute('aCenter', new THREE.InstancedBufferAttribute(centers, 3))
    geom.setAttribute('aBone', new THREE.InstancedBufferAttribute(bones, 4))
    geom.setAttribute('aWeight', new THREE.InstancedBufferAttribute(weights, 4, true))
    geom.setAttribute('aColor', new THREE.InstancedBufferAttribute(colors, 3, true))
    geom.setAttribute('aScale', new THREE.InstancedBufferAttribute(scales, 1))

    // 骨骼纹理（4 列 × N 骨骼，每行 4 个 vec4 = 一个 mat4）
    const boneCount = this.skeleton.bones.length
    this._boneData = new Float32Array(boneCount * 16)
    this.boneTexture = new THREE.DataTexture(
      this._boneData, 4, boneCount, THREE.RGBAFormat, THREE.FloatType,
    )
    this.boneTexture.needsUpdate = true

    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uBoneTex: { value: this.boneTexture },
        uFleckSize: { value: this.size },
        uRight: { value: new THREE.Vector3(1, 0, 0) },
        uUp: { value: new THREE.Vector3(0, 1, 0) },
        uScale: { value: 1.0 },
      },
      vertexShader: `
        attribute vec2 aCorner;
        attribute vec3 aCenter;
        attribute vec4 aBone;
        attribute vec4 aWeight;
        attribute vec3 aColor;
        attribute float aScale;
        uniform sampler2D uBoneTex;
        uniform float uFleckSize;
        uniform vec3 uRight;
        uniform vec3 uUp;
        uniform float uScale;
        varying vec3 vColor;
        mat4 boneMat(int bi) {
          return mat4(
            texelFetch(uBoneTex, ivec2(0, bi), 0),
            texelFetch(uBoneTex, ivec2(1, bi), 0),
            texelFetch(uBoneTex, ivec2(2, bi), 0),
            texelFetch(uBoneTex, ivec2(3, bi), 0)
          );
        }
        void main() {
          vec4 p = vec4(aCenter, 1.0);
          vec3 sk = vec3(0.0);
          sk += (boneMat(int(aBone.x)) * p).xyz * aWeight.x;
          sk += (boneMat(int(aBone.y)) * p).xyz * aWeight.y;
          sk += (boneMat(int(aBone.z)) * p).xyz * aWeight.z;
          sk += (boneMat(int(aBone.w)) * p).xyz * aWeight.w;
          float s = uFleckSize * (aScale > 0.0 ? aScale : 1.0) * 1.65;
          vec3 wp = sk + (uRight * aCorner.x + uUp * aCorner.y) * s;
          vColor = aColor;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(wp, 1.0);
        }
      `,
      fragmentShader: `
        varying vec3 vColor;
        void main() {
          gl_FragColor = vec4(vColor, 1.0);
        }
      `,
    })

    this.mesh = new THREE.Mesh(geom, mat)
    this.mesh.frustumCulled = false
    return this
  }

  /** 每帧更新骨骼纹理（蒙皮矩阵 = boneMatrixWorld * boneInverse） */
  update(camera) {
    if (!this.skeleton || !this._boneData) return
    const bones = this.skeleton.bones
    const inv = this.skeleton.boneInverses
    const d = this._boneData
    const tmp = new THREE.Matrix4()
    for (let i = 0; i < bones.length; i++) {
      tmp.multiplyMatrices(bones[i].matrixWorld, inv[i])
      const e = tmp.elements
      d[i * 16] = e[0]; d[i * 16 + 1] = e[1]; d[i * 16 + 2] = e[2]; d[i * 16 + 3] = e[3]
      d[i * 16 + 4] = e[4]; d[i * 16 + 5] = e[5]; d[i * 16 + 6] = e[6]; d[i * 16 + 7] = e[7]
      d[i * 16 + 8] = e[8]; d[i * 16 + 9] = e[9]; d[i * 16 + 10] = e[10]; d[i * 16 + 11] = e[11]
      d[i * 16 + 12] = e[12]; d[i * 16 + 13] = e[13]; d[i * 16 + 14] = e[14]; d[i * 16 + 15] = e[15]
    }
    this.boneTexture.needsUpdate = true
    const u = this.mesh.material.uniforms
    u.uRight.value.set(camera.matrixWorld.elements[0], camera.matrixWorld.elements[1], camera.matrixWorld.elements[2]).normalize()
    u.uUp.value.set(camera.matrixWorld.elements[4], camera.matrixWorld.elements[5], camera.matrixWorld.elements[6]).normalize()
  }
}
