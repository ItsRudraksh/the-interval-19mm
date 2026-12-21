import * as THREE from 'three/webgpu';

interface TrailPoint {
  x: number;
  y: number;
  age: number;
  force: number;
  vx: number;
  vy: number;
}

/**
 * Off-screen 256x256 velocity/repulsion trail texture (Bruno Imbrizi pattern).
 * Encodes smooth radial cursor force in R, velocity direction in G/B, with zero raycast stalls.
 */
export class TouchTrail {
  public readonly size = 256;
  public readonly canvas: HTMLCanvasElement;
  public readonly ctx: CanvasRenderingContext2D;
  public readonly texture: THREE.CanvasTexture;

  private points: TrailPoint[] = [];
  private readonly maxAge = 44;
  private readonly radius = 34;
  private lastX = 0.5;
  private lastY = 0.5;
  private hasLast = false;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.size;
    this.canvas.height = this.size;
    const ctx = this.canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Could not initialize 2D context for TouchTrail');
    }
    this.ctx = ctx;
    this.ctx.fillStyle = 'rgb(0, 128, 128)';
    this.ctx.fillRect(0, 0, this.size, this.size);

    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.generateMipmaps = false;
    this.texture.needsUpdate = true;
  }

  public addTouch(nx: number, ny: number, pressed = false): void {
    let vx = 0;
    let vy = 0;
    let force = pressed ? 1.0 : 0.45;
    if (this.hasLast) {
      vx = nx - this.lastX;
      vy = ny - this.lastY;
      const dist = Math.hypot(vx, vy);
      force = Math.min(1.0, (pressed ? 0.65 : 0.25) + dist * 22.0);
    }
    this.lastX = nx;
    this.lastY = ny;
    this.hasLast = true;

    this.points.push({ x: nx, y: ny, age: 0, force, vx, vy });
    if (this.points.length > 64) {
      this.points.shift();
    }
  }

  public update(): void {
    const ctx = this.ctx;
    ctx.fillStyle = 'rgb(0, 128, 128)';
    ctx.fillRect(0, 0, this.size, this.size);

    for (let i = this.points.length - 1; i >= 0; i--) {
      const p = this.points[i];
      p.age += 1;
      if (p.age > this.maxAge) {
        this.points.splice(i, 1);
      }
    }

    for (let i = 0; i < this.points.length; i++) {
      const p = this.points[i];
      const life = 1.0 - p.age / this.maxAge;
      const intensity = Math.sin(life * Math.PI * 0.5) * p.force;
      const px = p.x * this.size;
      const py = (1.0 - p.y) * this.size;
      const rad = this.radius * (0.65 + 0.55 * life);

      const gx = Math.round(128 + Math.max(-1, Math.min(1, p.vx * 35)) * 127);
      const gy = Math.round(128 + Math.max(-1, Math.min(1, -p.vy * 35)) * 127);
      const rVal = Math.round(Math.min(255, intensity * 255));

      const grad = ctx.createRadialGradient(px, py, rad * 0.08, px, py, rad);
      grad.addColorStop(0, `rgba(${rVal}, ${gx}, ${gy}, ${intensity.toFixed(3)})`);
      grad.addColorStop(1, `rgba(0, 128, 128, 0)`);

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(px, py, rad, 0, Math.PI * 2);
      ctx.fill();
    }

    this.texture.needsUpdate = true;
  }

  public dispose(): void {
    this.texture.dispose();
  }
}
