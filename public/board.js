import {limit} from './strategy.js';

export const mediaUrl = path => path ? new URL(path, 'https://media.valorant-api.com/').href : '';
const icons = {
  settings:'<circle cx="12" cy="12" r="4"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2m0-14-2 2M7 17l-2 2"/>',
  save:'<path d="M4 3h13l3 3v15H4zM8 3v6h8V3M8 21v-8h8v8"/>',
  camera:'<rect x="3" y="6" width="18" height="14" rx="2"/><path d="M7 6l2-3h6l2 3"/><circle cx="12" cy="13" r="3"/>',
  video:'<path d="M3 9h18v12H3zm0 0-1-5 18-3 1 5zM7 3l3 4m3-5 3 4"/>',
  share:'<circle cx="9" cy="7" r="4"/><path d="M2 22v-3a7 7 0 0 1 14 0v3m4-16v8m-4-4h8"/>',
  trash:'<path d="M4 6h16M8 6V3h8v3m2 0-1 15H7L6 6m4 4v7m4-7v7"/>',
  pencil:'<path d="m3 17 13-13 4 4L7 21H3zm11-11 4 4"/>',
  eraser:'<path d="m5 17-2-2L14 3l7 7-11 12H7zm4-9 7 7m-6 7h11"/>',
  note:'<rect x="4" y="3" width="16" height="18" rx="1"/><path d="M8 8h8m-8 4h8m-8 4h5"/>',
  image:'<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8" cy="9" r="1"/><path d="m4 18 5-5 3 3 4-5 5 7"/>',
  target:'<circle cx="11" cy="13" r="9"/><circle cx="11" cy="13" r="5"/><path d="m11 13 9-9m-4 0h4v4"/>',
  agent:'<circle cx="12" cy="7" r="4"/><path d="M4 21c0-9 16-9 16 0z"/>',
  ability:'<path d="m12 3 4 7H8zm-8 9h7v8H4z"/><circle cx="17" cy="16" r="4"/>',
  play:'<path fill="currentColor" d="m8 4 13 8-13 8z"/>',
  pause:'<path d="M8 4v16m8-16v16" stroke-width="4"/>',
  close:'<path d="m5 5 14 14m0-14L5 19"/>',
  volume:'<path d="M3 9h4l5-5v16l-5-5H3zm12-3a8 8 0 0 1 0 12m2-14a11 11 0 0 1 0 16"/>',
  mute:'<path d="M3 9h4l5-5v16l-5-5H3zm13 0 6 6m0-6-6 6"/>',
  file:'<path d="M5 2h10l4 4v16H5zm9 0v5h5m-8 4v7m0-7 4 1"/><circle cx="9" cy="18" r="2"/>'
};
export const icon = name => icons[name]
  ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+icons[name]+'</svg>'
  : name;
export const markerIcons = {'Spike':'◈','Vision':'◕','Cône':'▼','Flèche':'⬇','Position':'♟','Danger':'⚠','Drapeau':'⚑','Ancre':'⚓','Cible':'⊕','Étoile':'★','Point de repère':'◎'};

export function createBoard(canvas, getScene, sprites) {
  const ctx = canvas.getContext('2d');
  const textures = new Map();
  let view = {scale:1,x:0,y:0};
  let transform = {x:0,y:0,factor:1,flip:false};
  function getTexture(src, map = false) {
    if (!src) return null;
    if (textures.has(src)) return textures.get(src);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    textures.set(src, null);
    img.onload = () => {
      if (!map) textures.set(src, img);
      else {
        const raster = document.createElement('canvas');
        raster.width = img.width;
        raster.height = img.height;
        const mapCtx = raster.getContext('2d', {willReadFrequently:true});
        mapCtx.drawImage(img, 0, 0);
        const bitmap = mapCtx.getImageData(0, 0, raster.width, raster.height);
        for (let i=0;i<bitmap.data.length;i+=4) {
          const [red,green,blue] = [bitmap.data[i],bitmap.data[i+1],bitmap.data[i+2]];
          if (!bitmap.data[i+3] || green > red + 30) continue;
          const weight = limit((Math.max(red,green,blue) - 128) / 125, 0, 1);
          const isSite = red > blue + 15 && green > blue + 15;
          bitmap.data[i] = 15 + weight*30;
          bitmap.data[i+1] = (isSite ? 74 : 42) + weight*193;
          bitmap.data[i+2] = (isSite ? 83 : 55) + weight*163;
        }
        mapCtx.putImageData(bitmap,0,0);
        textures.set(src,raster);
      }
      render();
    };
    img.onerror = () => render();
    img.src = src;
    return null;
  }

  function drawAsset(context, item, x, y, size) {
    const sprite = sprites.get(item.icon);
    if (sprite) {
      const atlas = getTexture(sprite.url);
      if (!atlas) return false;
      const [left,top,tile] = sprite.region;
      context.drawImage(atlas,left,top,tile,tile,x,y,size,size);
      return true;
    }
    const image = getTexture(mediaUrl(item.icon));
    if (!image) return false;
    context.drawImage(image,x,y,size,size);
    return true;
  }

  function drawing(context, object) {
    const points = object.points;
    const [x,y] = points[0];
    const [ex,ey] = points.at(-1);
    context.strokeStyle = context.fillStyle = object.color;
    context.lineWidth = object.size;
    context.lineCap = context.lineJoin = 'round';
    if (object.style === 'dashed' || object.style === 'dashArrow') context.setLineDash([object.size*3, object.size*3]);
    context.beginPath();
    if (object.style === 'rectangle') context.rect(x,y,ex-x,ey-y);
    else {
      context.moveTo(x,y);
      const path = object.style === 'free' ? points.slice(1) : [[ex,ey]];
      for (const [px,py] of path) context.lineTo(px,py);
    }
    context.stroke();
    if (object.style === 'arrow' || object.style === 'dashArrow') {
      const angle = Math.atan2(ey-y,ex-x);
      const length = Math.max(12,object.size*4);
      context.beginPath();
      context.moveTo(ex,ey);
      context.lineTo(ex-length*Math.cos(angle-.52),ey-length*Math.sin(angle-.52));
      context.lineTo(ex-length*Math.cos(angle+.52),ey-length*Math.sin(angle+.52));
      context.closePath();
      context.fill();
    }
  }

  function agentToken(context, item, selected) {
    const size = item.size;
    const team = item.enemy ? '#e57579' : '#65c9c4';
    if (item.angle) {
      context.save();
      context.rotate(item.angle * Math.PI / 180);
      context.fillStyle = '#e9ffff';
      context.beginPath();
      context.moveTo(-size*.15,size*.53);
      context.lineTo(size*.15,size*.53);
      context.lineTo(0,size*.74);
      context.fill();
      context.restore();
    }
    context.beginPath();
    context.roundRect(-size/2,-size/2,size,size,4);
    context.fillStyle = team;
    context.fill();
    context.save();
    context.clip();
    if (!drawAsset(context,item,-size/2,-size/2,size)) {
      context.fillStyle = '#10212b';
      context.font = 'bold ' + Math.round(size*.42) + 'px system-ui';
      context.textAlign = 'center';
      context.textBaseline = 'middle';
      context.fillText(item.name.slice(0,2),0,1);
    }
    context.restore();
    if (selected) {
      context.strokeStyle = '#e9ffff';
      context.lineWidth = 2;
      context.stroke();
    }
  }

  function abilityEffect(context, item) {
    const {size, shape, color} = item;
    const tone = color === '#ffffff' && !shape ? (item.enemy ? '#ff6574' : '#2dc1f2') : color;
    const radius = size/2;
    context.lineWidth = 2;
    context.lineCap = 'round';
    context.lineJoin = 'round';
    context.strokeStyle = tone;
    context.fillStyle = tone+'38';
    context.beginPath();
    if (shape === 'wall') {
      const width = Math.max(12, size*.105);
      context.roundRect(-radius,-width/2,size,width,3);
      context.fill();
      context.stroke();
    } else if (shape === 'ray') {
      const width = Math.max(14,size*.16);
      context.moveTo(0,-width/2);
      context.lineTo(size-width,-width/2);
      context.lineTo(size-width,-width);
      context.lineTo(size,0);
      context.lineTo(size-width,width);
      context.lineTo(size-width,width/2);
      context.lineTo(0,width/2);
      context.closePath();
      context.fill();
      context.stroke();
    } else if (shape === 'cone') {
      context.moveTo(0,0);
      context.arc(0,0,size,-Math.PI/5,Math.PI/5);
      context.closePath();
      context.fill();
      context.stroke();
    } else if (shape === 'smoke') {
      const glow = context.createRadialGradient(-radius*.25,-radius*.3,1,0,0,radius);
      glow.addColorStop(0,tone+'f0');
      glow.addColorStop(.79,tone+'d5');
      glow.addColorStop(1,tone+'86');
      context.fillStyle = glow;
      context.arc(0,0,radius,0,2*Math.PI);
      context.fill();
      context.stroke();
    } else if (shape === 'fire' || shape === 'flash') {
      const spikes = shape === 'flash' ? 8 : 13;
      for (let i=0;i<spikes*2;i++) {
        const angle = i*Math.PI/spikes;
        const distance = radius*(i%2 ? .72 : 1);
        context.lineTo(Math.cos(angle)*distance,Math.sin(angle)*distance);
      }
      context.closePath();
      context.fill();
      context.stroke();
    } else if (shape !== 'device') {
      context.arc(0,0,radius,0,2*Math.PI);
      context.fill();
      context.stroke();
      context.beginPath();
      context.setLineDash([3,5]);
      context.arc(0,0,radius*.79,0,2*Math.PI);
      context.stroke();
      context.setLineDash([]);
    }
    if (shape === 'smoke') return;
    const iconRadius = Math.min(17,Math.max(11,size*.35));
    context.beginPath();
    context.arc(0,0,iconRadius,0,2*Math.PI);
    context.fillStyle = '#13232f';
    context.fill();
    context.strokeStyle = item.enemy ? '#ff7885' : tone;
    context.stroke();
    if (!drawAsset(context,item,-iconRadius*.7,-iconRadius*.7,iconRadius*1.4)) {
      context.fillStyle = '#faffff';
      context.font = `bold ${iconRadius}px system-ui`;
      context.textAlign = 'center';
      context.textBaseline = 'middle';
      context.fillText(item.name.slice(0,2),0,0);
    }
  }

  function drawObject(context, item, selected, flip) {
    const [x,y] = item.position;
    const size = item.size;
    context.save();
    context.globalAlpha = item.opacity;
    if (item.kind === 'drawing') drawing(context,item);
    else {
      context.translate(x,y);
      if (item.kind === 'agent') {
        if (flip) context.rotate(Math.PI);
        agentToken(context,item,selected);
      } else if (item.kind === 'ability') {
        context.rotate(item.angle * Math.PI / 180);
        abilityEffect(context,item);
      } else {
        context.rotate(item.angle * Math.PI / 180 + (flip ? Math.PI : 0));
        if (item.kind === 'note') {
          context.font = '600 '+size+'px system-ui';
          context.textBaseline = 'middle';
          context.fillStyle = '#0c1218da';
          const width = Math.min(780,context.measureText(item.name).width);
          context.fillRect(-6,-size*.7,width+12,size*1.4);
          context.fillStyle = item.color;
          context.fillText(item.name,0,0,780);
        } else if (item.kind === 'image') {
          const img = getTexture(item.src);
          if (img) context.drawImage(img,-size/2,-size/2,size,size);
        } else {
          if (['Vision','Cône'].includes(item.name)) {
            context.fillStyle = item.color+'48';
            context.beginPath();
            context.moveTo(0,0);
            context.arc(0,0,size*1.5,-Math.PI*.73,-Math.PI*.27);
            context.closePath();
            context.fill();
          }
          context.beginPath();
          context.arc(0,0,size/2,0,2*Math.PI);
          context.fillStyle = '#14232e';
          context.fill();
          context.strokeStyle = item.color;
          context.lineWidth = 3;
          context.stroke();
          context.font = 'bold '+Math.max(14,size/2)+'px system-ui';
          context.fillStyle = '#fff';
          context.textAlign = 'center';
          context.textBaseline = 'middle';
          context.fillText(markerIcons[item.name] || item.name.slice(0,2),0,1);
        }
      }
    }
    context.restore();
    if (selected && item.kind !== 'agent') {
      context.save();
      context.strokeStyle = '#faffff';
      context.lineWidth = 2;
      context.setLineDash([5,4]);
      const selectionSize = item.kind === 'ability' && ['cone','ray','wall'].includes(item.shape) ? 40 : size;
      context.strokeRect(x-selectionSize/2-5,y-selectionSize/2-5,selectionSize+10,selectionSize+10);
      context.restore();
    }
  }

  function render(target = canvas, scene = getScene(), viewport = view) {
    const context = target === canvas ? ctx : target.getContext('2d');
    const dpi = target === canvas ? Math.min(window.devicePixelRatio || 1,2) : 1;
    const width = target === canvas ? canvas.clientWidth : target.width;
    const height = target === canvas ? canvas.clientHeight : target.height;
    if (!width || !height) return;
    if (target === canvas && (target.width !== Math.round(width*dpi) || target.height !== Math.round(height*dpi))) {
      target.width = Math.round(width*dpi);
      target.height = Math.round(height*dpi);
    }
    const factor = Math.min((width-18)/1000,(height-28)/1000)*viewport.scale;
    const x = width/2 + viewport.x, y = height/2 + viewport.y, flip = scene.side === 'defense';
    if (target === canvas) transform = {x,y,factor,flip};
    context.setTransform(dpi,0,0,dpi,0,0);
    context.fillStyle = '#0c1218';
    context.fillRect(0,0,width,height);
    context.translate(x,y);
    context.scale(flip ? -factor : factor, flip ? -factor : factor);
    context.translate(-500,-500);
    const map = getTexture(mediaUrl(scene.map?.icon),true);
    if (map) context.drawImage(map,0,0,1000,1000);
    else {
      context.strokeStyle = '#243a46';
      context.strokeRect(70,70,860,860);
      for (let i=100;i<950;i+=50) {
        context.beginPath();
        context.moveTo(i,70);
        context.lineTo(i,930);
        context.moveTo(70,i);
        context.lineTo(930,i);
        context.stroke();
      }
    }
    const labels = scene.map?.labels ?? [];
    for (const [name,site,lx,ly] of labels) {
      if (name !== 'Site' && !scene.showLabels) continue;
      context.save();
      context.translate(lx*1000,ly*1000);
      if (flip) context.rotate(Math.PI);
      context.textAlign = 'center';
      context.fillStyle = '#edffff';
      context.font = name === 'Site' ? 'bold 25px system-ui' : '14px system-ui';
      context.fillText(name === 'Site' ? site : name,0,0);
      context.restore();
    }
    const ordered = scene.objects.filter(item => item.kind !== 'agent').concat(scene.objects.filter(item => item.kind === 'agent'));
    const live = target === canvas;
    for (const object of ordered) drawObject(context,object,live && object.id === scene.selected,flip);
    if (live && scene.dropPreview) {
      const ghost = scene.dropPreview;
      drawObject(context,ghost,false,flip);
      const [gx,gy] = ghost.position;
      context.beginPath();
      context.arc(gx,gy,9,0,Math.PI*2);
      context.strokeStyle = '#e0fbffba';
      context.lineWidth = 1.5;
      context.setLineDash([2,4]);
      context.stroke();
      context.setLineDash([]);
    }
  }

  function point(clientX,clientY) {
    const rect = canvas.getBoundingClientRect();
    const {x,y,factor,flip} = transform;
    const scale = flip ? -factor : factor;
    return [500+(clientX-rect.x-x)/scale,500+(clientY-rect.y-y)/scale];
  }
  function hit(objects, [x,y]) {
    const agent = objects.findLast(item => item.kind === 'agent' &&
      Math.max(Math.abs(x-item.position[0]),Math.abs(y-item.position[1])) <= item.size/2+6);
    if (agent) return agent;
    return objects.findLast(object => {
      if (object.kind === 'agent') return false;
      if (object.kind === 'drawing') {
        const points = object.points;
        const start = points[0], end = points.at(-1);
        const outline = object.style === 'rectangle'
          ? [start,[end[0],start[1]],end,[start[0],end[1]],start]
          : object.style === 'free' ? points : [start,end];
        return outline.some(([bx,by], index) => {
          if (!index) return false;
          const [ax,ay] = outline[index-1], dx = bx-ax, dy = by-ay;
          const fraction = limit(((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy || 1),0,1);
          return Math.hypot(x-ax-fraction*dx,y-ay-fraction*dy) < Math.max(12,object.size*2);
        });
      }
      const [ox,oy] = object.position;
      if (object.kind === 'note') return Math.abs(y-oy) < object.size && Math.abs(x-ox) < object.size*Math.max(1,object.name.length*.6);
      if (object.kind === 'ability') {
        const radius = object.size/2+8;
        const angle = (object.angle ?? 0)*Math.PI/180;
        const dx = x-ox, dy = y-oy;
        const along = dx*Math.cos(angle)+dy*Math.sin(angle);
        const across = dy*Math.cos(angle)-dx*Math.sin(angle);
        if (object.shape === 'wall') return Math.abs(along) < radius && Math.abs(across) < Math.max(12,object.size*.053)+5;
        if (object.shape === 'ray') return along > -18 && along < object.size+8 && Math.abs(across) < Math.max(18,object.size*.08);
        if (object.shape === 'cone') return Math.hypot(dx,dy) < 20 || (Math.abs(Math.atan2(across,along)) < Math.PI/5 && Math.hypot(dx,dy) < object.size);
        if (object.shape === 'device') return Math.hypot(dx,dy) < 23;
      }
      return Math.hypot(x-ox,y-oy) < object.size/2+8;
    });
  }
  for (const url of new Set(Array.from(sprites.values(), sprite => sprite.url))) getTexture(url);
  new ResizeObserver(() => render()).observe(canvas);
  return {
    render, point, hit,
    pan(dx,dy) { view.x += dx; view.y += dy; render(); },
    zoom(delta, clientX, clientY) {
      const rect = canvas.getBoundingClientRect();
      const next = limit(view.scale * Math.exp(-delta*.001),.5,4);
      const ratio = next/view.scale;
      const x = clientX-rect.x-rect.width/2, y = clientY-rect.y-rect.height/2;
      view.x = x + (view.x-x)*ratio;
      view.y = y + (view.y-y)*ratio;
      view.scale = next;
      render();
    },
    reset() {view = {scale:1,x:0,y:0}; render();},
    exportFrame(target,scene) {render(target,scene,{scale:1,x:0,y:0});}
  };
}
