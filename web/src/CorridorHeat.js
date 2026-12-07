import L from 'leaflet';
import { RISK_COLORS } from './format';

const RADIUS = 34;
const CENTER_ALPHA = [0x49,0x5d,0x73,0x86,0x96];

function stamp(color, risk, ratio) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = RADIUS * 2 * ratio;
  const ctx = canvas.getContext('2d');
  ctx.scale(ratio, ratio);
  const gradient = ctx.createRadialGradient(RADIUS, RADIUS, 2, RADIUS, RADIUS, RADIUS);
  const alpha = CENTER_ALPHA[risk];
  gradient.addColorStop(0, color + alpha.toString(16));
  gradient.addColorStop(.45, color + Math.round(alpha*.68).toString(16));
  gradient.addColorStop(1, color + '00');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, RADIUS * 2, RADIUS * 2);
  return canvas;
}

export default class CorridorHeat extends L.Layer {
  constructor() {
    super();
    this.samples = [];
    this.frame = null;
  }

  onAdd(map) {
    this.map = map;
    this.canvas = L.DomUtil.create('canvas', 'leaflet-layer leaflet-zoom-hide corridor-heat');
    map.getPane('forecastPane').append(this.canvas);
    this.schedule();
  }

  onRemove() {
    cancelAnimationFrame(this.frame);
    this.frame = null;
    this.canvas.remove();
  }

  getEvents() {
    return { moveend: this.schedule, zoomend: this.schedule, resize: this.schedule };
  }

  setSamples(samples) {
    this.samples = samples;
    this.schedule();
  }

  schedule() {
    if (this.frame !== null) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = null;
      this.draw();
    });
  }

  draw() {
    const {x: width,y: height} = this.map.getSize();
    const ratio = Math.min(devicePixelRatio || 1, 2);
    const pixelWidth = Math.round(width * ratio);
    const pixelHeight = Math.round(height * ratio);
    if (this.canvas.width !== pixelWidth || this.canvas.height !== pixelHeight) {
      this.canvas.width = pixelWidth;
      this.canvas.height = pixelHeight;
      Object.assign(this.canvas.style, {width: `${width}px`, height: `${height}px`});
    }
    L.DomUtil.setPosition(this.canvas,this.map.containerPointToLayerPoint([0,0]));
    const ctx = this.canvas.getContext('2d');
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0,0,width,height);
    if (this.ratio !== ratio) {
      this.ratio = ratio;
      this.stamps = RISK_COLORS.map((color,risk) => stamp(color, risk, ratio));
    }
    // Painting the actual risk colors keeps a cluster of Low samples green.
    // Draw severe conditions last so nearby lower risks cannot obscure them.
    for (const [latLng, risk] of this.samples) {
      const {x,y} = this.map.latLngToContainerPoint(latLng);
      if (x < -RADIUS || y < -RADIUS || x > width + RADIUS || y > height + RADIUS) continue;
      ctx.drawImage(this.stamps[risk], x-RADIUS, y-RADIUS, RADIUS*2, RADIUS*2);
    }
  }
}
