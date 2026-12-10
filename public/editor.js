import {clone, frameAt, limit, newStrategy, playbackTrack, stepCount, validateStrategy} from './strategy.js';
import {createBoard, icon, markerIcons, mediaUrl} from './board.js';
import {createRooms} from './rooms.js';

const $ = id => document.getElementById(id);
const catalog = await fetch('./catalog.json').then(response => response.json());
const maps = catalog.maps;
const agents = catalog.agents;
const sprites = new Map();
for (const [assets,file,columns] of [
  [agents,'portraits.webp',6],
  [agents.flatMap(agent => agent.abilities),'spells.webp',12]
]) {
  const rows = Math.ceil(assets.length/columns);
  const url = new URL(file,import.meta.url).href;
  for (const asset of assets) {
    if (asset.sprite) sprites.set(asset.icon,{region:asset.sprite,columns,rows,url});
  }
}
const spellsByIcon = new Map(agents.flatMap(agent => agent.abilities.map(ability => [ability.icon,{...ability,agent:agent.name}])));
const toolDefs = [
  ['draw','Crayon (Q)','pencil'],['erase','Gomme (E)','eraser'],['note','Note','note'],
  ['image','Insérer une image','image'],['marker','Point de repère','target'],
  ...Object.keys(markerIcons).filter(name => name !== 'Point de repère').map(name => ['marker',name,markerIcons[name]])
];
const drawingStyles = [['line','Trait','╱'],['arrow','Flèche','↗'],['rectangle','Rectangle','□'],['dashed','Pointillés','┄'],['dashArrow','Flèche pointillée','⇢'],['free','Main levée','〰']];
const deleteGroups = [['agent','Agents','agent'],['utility','Compétences et marqueurs','ability'],['drawing','Dessins','pencil'],['note','Notes','note'],['image','Images','image']];
const stockColors = ['#ffffff','#000000','#ff463e','#ffe641','#92cb55','#2196e8'];
const storageKey = 'rea-val.strategy.v1';
const favorites = new Set(loadLocal('rea-val.favorites',[]));
const canvas = $('canvas');
let strategy;
let step = 0, selected = null, tool = null, placement = null, dragged = null, gesture = null;
let drawStyle = 'line', color = '#ffffff', opacity = 1, thickness = 6, ally = true, filter = 'all';
let undoStack = [], redoStack = [], clipboard = null, toastTimer, playback = null, preview = null;
let audioPlayer = new Audio(), muted = false, recording = null, exporting = false;
let paletteSignature = '';
let spellAnchor = null, spellCloseTimer, dropPreview = null;
const dragImage = document.createElement('canvas');
dragImage.width = dragImage.height = 1;

function loadLocal(key,fallback) {
  try {return JSON.parse(localStorage.getItem(key)) ?? fallback;} catch {return fallback;}
}
function storeLocal(key,value) {
  try {localStorage.setItem(key,JSON.stringify(value)); return true;} catch {return false;}
}
function notify(message) {
  $('toast').textContent = message;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {$('toast').hidden = true;},4500);
}
function getMap() {
  return maps.find(map => map.name === strategy.map) ?? maps.find(map => map.name === 'Bind') ?? maps[0];
}
function loadStrategy(value) {
  const validated = validateStrategy(value);
  for (const {objects} of validated.steps) {
    for (const object of objects) {
      if (object.kind !== 'ability' || object.shape) continue;
      const ability = spellsByIcon.get(object.icon);
      if (!ability) continue;
      object.shape = ability.shape;
      object.agent = ability.agent;
      object.color = ability.color;
      if (object.size === 66) object.size = ability.size;
    }
  }
  return validated;
}
function readInitial() {
  try {
    if (location.hash.startsWith('#strat=')) {
      const encoded = location.hash.slice(7).replaceAll('-','+').replaceAll('_','/');
      return loadStrategy(JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(encoded), c => c.charCodeAt(0)))));
    }
    const local = loadLocal(storageKey,null);
    if (local) return loadStrategy(local);
  } catch (error) { notify(error.message); }
  return newStrategy();
}
strategy = readInitial();
const objects = () => strategy.steps[step].objects;
const chosen = () => objects().find(item => item.id === selected);
function scene(frame) {
  return {map:getMap(),side:strategy.side,showLabels:strategy.showLabels,
    objects:frame?.objects ?? objects(),selected:frame ? null : selected,dropPreview:frame ? null : dropPreview};
}
const board = createBoard(canvas,() => scene(preview),sprites);
const rooms = createRooms({
  receive(data) {
    stopPlayback();
    gesture = placement = selected = null;
    strategy = loadStrategy(data);
    undoStack = []; redoStack = [];
    storeLocal(storageKey,strategy);
    update();
  },
  conflict() {notify('Une modification simultanée a interrompu la synchronisation. Votre version reste disponible sur cet appareil.');},
  notify
});

function button(label, content, action) {
  const element = document.createElement('button');
  element.type = 'button';
  element.title = label;
  element.setAttribute('aria-label',label);
  element.innerHTML = icon(content);
  if (action) element.addEventListener('click',action);
  return element;
}
function active(element,value) {
  element.classList.toggle('active',value);
  element.setAttribute('aria-pressed',String(value));
}
function mountButtons() {
  document.querySelectorAll('[data-icon]').forEach(element => {
    element.innerHTML = icon(element.dataset.icon);
    element.setAttribute('aria-label',element.title);
  });
  const steps = Array.from({length:stepCount},(_,i) => {
    const element = button('Étape '+(i+1),String(i+1),() => selectStep(i));
    element.addEventListener('dblclick',() => copyPrevious(i));
    element.addEventListener('contextmenu',event => {
      event.preventDefault();
      selectStep(i);
      dialog('Étape '+(i+1),[
        button('Dupliquer l’étape précédente','Dupliquer l’étape précédente',() => {copyPrevious(i);$('dialog').close();}),
        button('Vider l’étape','Vider l’étape',() => {clear('step');$('dialog').close();})
      ]);
    });
    return element;
  });
  $('steps').append(...steps);
  $('clear-types').append(...deleteGroups.map(([type,label,symbol]) => button('Supprimer '+label.toLowerCase(),symbol,() => clear(type))));
  $('tools').append(...toolDefs.map(([kind,label,symbol],i) => {
    const element = button(label,symbol,() => chooseTool(i));
    if (i<5) element.classList.add('accent');
    return element;
  }));
  $('maps').append(...maps.slice().sort((a,b) => a.name.localeCompare(b.name)).map(map => {
    const element = button(map.name,'',() => {
      if (map.name !== strategy.map && strategy.steps.some(part => part.objects.length)
          && !confirm('Changer de carte et conserver les positions actuelles ?')) return;
      commit(() => {strategy.map = map.name;});
      board.reset();
      toggleMaps(false);
    });
    element.className = 'map-option';
    element.textContent = map.name;
    backdrop(element,map.banner);
    return element;
  }));
  const roles = [...new Set(agents.map(agent => agent.role))].filter(Boolean).sort();
  const roleIcons = {'Contrôleur':'◈','Duelliste':'✥','Initiateur':'◉','Sentinelle':'⟐'};
  $('roles').append(...roles.map(role => {
    const control = button(role,roleIcons[role] ?? '•',() => {filter = filter === role ? 'all' : role;renderPalette();});
    control.dataset.filter = role;
    return control;
  }));
}
function backdrop(element,path) {
  element.style.backgroundImage = 'linear-gradient(90deg,#0c121868,#0c121844),url("'+mediaUrl(path)+'")';
}
function toggleMaps(value) {
  const open = value ?? $('maps').hidden;
  $('maps').hidden = !open;
  $('map-button').setAttribute('aria-expanded',String(open));
}
function assetIcon(asset,onError) {
  const sprite = sprites.get(asset.icon);
  if (!sprite) {
    const image = new Image();
    image.alt = '';
    image.draggable = false;
    image.addEventListener('error',() => {image.remove();onError?.();},{once:true});
    image.src = mediaUrl(asset.icon);
    return image;
  }
  const element = document.createElement('span');
  const [left,top,size] = sprite.region;
  element.className = 'sprite-image';
  element.setAttribute('aria-hidden','true');
  element.style.backgroundImage = 'url("'+sprite.url+'")';
  element.style.backgroundSize = (sprite.columns*100)+'% '+(sprite.rows*100)+'%';
  element.style.backgroundPosition = (left/size/(sprite.columns-1)*100)+'% '+(top/size/(sprite.rows-1)*100)+'%';
  return element;
}
function renderPalette() {
  const present = new Set(objects().filter(object => object.kind === 'agent' && object.enemy === !ally).map(object => object.name));
  const signature = JSON.stringify([filter,filter === 'placed' ? [...present] : null,[...favorites]]);
  const markCards = () => {
    for (const card of $('palette').querySelectorAll('button[data-agent]')) {
      card.classList.toggle('placed',present.has(card.dataset.agent));
      card.classList.toggle('enemy',!ally);
    }
  };
  document.querySelectorAll('[data-filter]').forEach(element => active(element,element.dataset.filter === filter));
  $('team').setAttribute('aria-checked',String(ally));
  $('team-label').firstChild.textContent = ally ? 'Allié' : 'Ennemi';
  if (signature === paletteSignature) return markCards();
  hideAgentSpells();
  paletteSignature = signature;
  const scroll = $('palette').scrollLeft;
  const visible = agents.filter(agent => filter === 'all' || agent.role === filter ||
    (filter === 'placed' && present.has(agent.name)) || (filter === 'favorite' && favorites.has(agent.name)));
  $('palette').replaceChildren(...visible.map(agent => {
    const element = button(agent.name,'',() => {
      showAgentSpells(agent,element);
      placeFromPalette(agentItem(agent));
    });
    element.className = 'agent-card';
    element.dataset.agent = agent.name;
    element.setAttribute('aria-controls','agent-spells');
    element.draggable = true;
    const portrait = assetIcon(agent,() => element.classList.add('portrait-unavailable'));
    const label = document.createElement('span');
    label.textContent = agent.name+(favorites.has(agent.name) ? ' ★' : '');
    element.append(portrait,label);
    element.addEventListener('pointerenter',() => showAgentSpells(agent,element));
    element.addEventListener('pointerleave',scheduleSpellClose);
    element.addEventListener('focus',() => showAgentSpells(agent,element));
    element.addEventListener('keydown',event => {
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        showAgentSpells(agent,element);
        $('agent-spells').querySelector('button')?.focus();
      } else if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
        event.preventDefault();
        agentOptions(agent);
      }
    });
    element.addEventListener('dragstart',event => beginPaletteDrag(event,agentItem(agent)));
    element.addEventListener('dragend',finishPaletteDrag);
    element.addEventListener('contextmenu',event => {event.preventDefault(); agentOptions(agent);});
    return element;
  }));
  $('palette').scrollLeft = scroll;
  markCards();
}
function update() {
  const map = getMap();
  $('map-button').textContent = map.name;
  backdrop($('map-button'),map.banner);
  for (const element of $('maps').children) element.hidden = element.textContent === map.name;
  const defense = strategy.side === 'defense';
  $('side').classList.toggle('defense',defense);
  $('side').lastElementChild.textContent = defense ? 'Défense' : 'Attaque';
  [...$('steps').children].forEach((element,i) => {
    active(element,i === (preview?.index ?? step));
    element.classList.toggle('filled',strategy.steps[i].objects.length > 0);
  });
  $('clear-step').textContent = 'Étape de séquence '+(step+1);
  [...$('tools').children].forEach((element,index) => active(element,index === tool));
  const track = playbackTrack(strategy.steps);
  $('scrub').max = totalTime(track);
  $('scrub').value = playback?.time ?? 0;
  renderPalette();
  renderInspector();
  renderTimeline(track);
  board.render();
}
function persist() {
  if (!storeLocal(storageKey,strategy)) notify('Le stockage local est plein. Exportez la stratégie pour la conserver.');
  rooms.update(clone(strategy));
}
function checkpoint(before) {
  undoStack.push(before);
  if (undoStack.length > 40) undoStack.shift();
  redoStack = [];
  preview = null;
  persist();
  update();
}
function commit(action) {
  stopPlayback();
  const before = clone(strategy);
  action();
  checkpoint(before);
}
function historyMove(from,to) {
  if (!from.length) return;
  stopPlayback();
  to.push(clone(strategy));
  strategy = from.pop();
  selected = null;
  persist();
  update();
}
function selectStep(index) {
  stopPlayback();
  step = limit(index,0,stepCount-1);
  selected = null;
  update();
}
function clear(group) {
  if (group === 'all' && strategy.steps.some(part => part.objects.length) && !confirm('Supprimer les éléments de toutes les étapes ?')) return;
  commit(() => {
    if (group === 'all') strategy.steps.forEach(part => {part.objects = [];part.seconds = 0;});
    else if (group === 'step') strategy.steps[step].objects = [];
    else strategy.steps[step].objects = objects().filter(object => group === 'utility'
      ? !['ability','marker'].includes(object.kind) : object.kind !== group);
    selected = null;
  });
}
function copyPrevious(index) {
  if (!index) return;
  if (strategy.steps[index].objects.length && !confirm('Remplacer les éléments de cette étape ?')) return;
  step = index;
  commit(() => {strategy.steps[index].objects = clone(strategy.steps[index-1].objects);selected = null;});
}
function baseItem(props,position) {
  return {id:crypto.randomUUID(),position,color,angle:0,opacity:1,size:40,enemy:false,icon:'',...props};
}
function addObject(props,position) {
  if (objects().length >= 250) return notify('Cette étape a atteint sa limite de 250 éléments.');
  commit(() => {
    const item = baseItem(props,position);
    objects().push(item);
    selected = item.id;
  });
}
function removeSelected() {
  if (!chosen()) return;
  commit(() => {strategy.steps[step].objects = objects().filter(item => item.id !== selected);selected = null;});
}
function dialog(title,children) {
  const heading = document.createElement('h2');
  heading.textContent = title;
  $('dialog-body').replaceChildren(heading,...children);
  if (!$('dialog').open) $('dialog').showModal();
}
function field(label,input) {
  const element = document.createElement('label');
  element.append(label,input);
  return element;
}
function input(type,value,onChange,attributes = {}) {
  const control = document.createElement('input');
  control.type = type;
  Object.assign(control,attributes);
  control.value = value;
  control.addEventListener('change',() => onChange(control));
  return control;
}
function textNode(tag,text) {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}
const agentItem = (agent,enemy = !ally) => ({
  kind:'agent',name:agent.name,icon:agent.icon,enemy,size:42
});
const abilityItem = (agent,ability,enemy = !ally) => ({
  kind:'ability',agent:agent.name,name:ability.name,icon:ability.icon,enemy,
  shape:ability.shape,size:ability.size,color:ability.color
});
function palettePosition() {
  const used = objects();
  return Array.from({length:25},(_,i) => [
    390 + (i%5)*52,
    390 + Math.floor(i/5)*52
  ]).find(point => !used.some(existing => Math.hypot(
    point[0]-existing.position[0],point[1]-existing.position[1]
  ) < 42)) ?? [500,500];
}
function showDropPreview(item,position = palettePosition()) {
  dropPreview = {position,angle:0,opacity:.65,...item};
  board.render();
}
function clearDropPreview() {
  if (!dropPreview) return;
  dropPreview = null;
  board.render();
}
function placeFromPalette(item) {
  const position = palettePosition();
  clearDropPreview();
  tool = null;
  placement = null;
  renderToolOptions();
  addObject(item,position);
}
function beginPaletteDrag(event,item) {
  dragged = item;
  clearDropPreview();
  clearTimeout(spellCloseTimer);
  event.dataTransfer.setDragImage(dragImage,0,0);
  event.dataTransfer.setData('text/plain',item.name);
  event.dataTransfer.effectAllowed = 'copy';
}
function finishPaletteDrag() {
  dragged = null;
  hideAgentSpells();
}
function hideAgentSpells() {
  clearTimeout(spellCloseTimer);
  spellAnchor?.removeAttribute('aria-expanded');
  spellAnchor = null;
  $('agent-spells').hidden = true;
  if (!dragged) clearDropPreview();
}
function scheduleSpellClose() {
  clearTimeout(spellCloseTimer);
  if (!dragged) spellCloseTimer = setTimeout(() => {
    if (!$('agent-spells').contains(document.activeElement)) hideAgentSpells();
  },220);
}
function showAgentSpells(agent,anchor) {
  clearTimeout(spellCloseTimer);
  const strip = $('agent-spells');
  if (spellAnchor !== anchor) {
    if (!dragged) clearDropPreview();
    spellAnchor?.removeAttribute('aria-expanded');
    spellAnchor = anchor;
    anchor.setAttribute('aria-expanded','true');
    strip.replaceChildren(...abilityButtons(agent,() => !ally,{compact:true}));
  }
  strip.hidden = false;
  positionAgentSpells();
}
function positionAgentSpells() {
  if (!spellAnchor) return;
  const rect = spellAnchor.getBoundingClientRect();
  const palette = $('palette').getBoundingClientRect();
  if (rect.right <= palette.left || rect.left >= palette.right) return hideAgentSpells();
  const strip = $('agent-spells');
  const maxLeft = document.documentElement.clientWidth-strip.offsetWidth-5;
  strip.style.left = Math.max(5,Math.min(maxLeft,rect.left+(rect.width-strip.offsetWidth)/2))+'px';
  const above = rect.top-strip.offsetHeight-8;
  strip.style.top = (above > 51 ? above : rect.bottom+6)+'px';
}

function agentOptions(agent) {
  hideAgentSpells();
  dialog(agent.name,[
    button('Placer l’agent','Placer l’agent',() => {placeFromPalette(agentItem(agent));$('dialog').close();}),
    button('Basculer favori',favorites.has(agent.name) ? 'Retirer des favoris' : 'Ajouter aux favoris',() => {
      if (favorites.has(agent.name)) favorites.delete(agent.name); else favorites.add(agent.name);
      storeLocal('rea-val.favorites',[...favorites]);renderPalette();$('dialog').close();
    }),
    abilityList(agent,!ally,() => $('dialog').close())
  ]);
}
function abilityButtons(agent,isEnemy,{compact = false,after} = {}) {
  const available = compact ? agent.abilities.filter(ability => ability.slot !== 'Passive') : agent.abilities;
  return available.map(ability => {
    const control = button(ability.name,'',() => {
      placeFromPalette(abilityItem(agent,ability,isEnemy()));
      after?.();
    });
    const label = textNode('span',ability.name);
    label.hidden = compact;
    const portrait = assetIcon(ability,() => {label.hidden = false;});
    const getItem = () => abilityItem(agent,ability,isEnemy());
    control.draggable = true;
    control.append(portrait,label);
    const show = () => {if (!dragged && !preview) showDropPreview(getItem());};
    const clear = () => {if (!dragged) clearDropPreview();};
    control.addEventListener('pointerenter',show);
    control.addEventListener('pointerleave',clear);
    control.addEventListener('focus',show);
    control.addEventListener('blur',clear);
    control.addEventListener('dragstart',event => beginPaletteDrag(event,getItem()));
    control.addEventListener('dragend',finishPaletteDrag);
    return control;
  });
}
function abilityList(agent,enemy,after) {
  const abilities = document.createElement('div');
  abilities.className = 'abilities';
  abilities.append(...abilityButtons(agent,() => enemy,{after}));
  return abilities;
}
function renderInspector() {
  const item = chosen();
  const aside = $('inspector');
  if (preview || !item) return aside.replaceChildren();
  const nodes = [textNode('h2',item.name || 'Dessin')];
  const edit = (name,newValue) => commit(() => {item[name] = newValue;});
  if (item.kind === 'note') {
    const textarea = document.createElement('textarea');
    textarea.maxLength = 160;
    textarea.value = item.name;
    textarea.addEventListener('change',() => edit('name',textarea.value));
    nodes.push(field('Texte',textarea));
  }
  if (item.kind !== 'drawing') {
    const fieldName = item.kind === 'ability' && ['wall','ray','cone'].includes(item.shape) ? 'Portée' : 'Taille';
    const max = ['ability','image'].includes(item.kind) ? 600 : 250;
    nodes.push(field(fieldName,input('range',item.size,control => edit('size',+control.value),{min:14,max})));
    nodes.push(field('Rotation',input('range',item.angle,control => edit('angle',+control.value),{min:-180,max:180})));
  }
  if (['ability','agent'].includes(item.kind)) {
    const enemy = item.enemy;
    nodes.push(button(enemy ? 'Passer en allié' : 'Passer en ennemi',enemy ? 'Passer en allié' : 'Passer en ennemi',() => edit('enemy',!enemy)));
  }
  const agent = agents.find(entry => entry.name === (item.kind === 'agent' ? item.name : item.agent));
  if (agent) nodes.push(abilityList(agent,item.enemy));
  nodes.push(button('Copier à l’étape suivante','Copier à l’étape suivante',() => {
    if (step === stepCount-1) return notify('La séquence est déjà à la dernière étape.');
    commit(() => {
      const next = strategy.steps[step+1].objects;
      if (!next.some(object => object.id === item.id) && next.length < 250) next.push(clone(item));
      step++;
    });
  }),button('Supprimer','Supprimer',removeSelected));
  aside.replaceChildren(...nodes);
}
function chooseTool(index) {
  const [kind,label] = toolDefs[index];
  selected = placement = null;
  if (kind === 'image') {
    tool = null;
    upload('image/png,image/jpeg,image/webp,image/gif',async file => {
      const src = await mediaFile(file,'image');
      placement = {kind:'image',src,name:file.name.slice(0,160),size:170};
      update();
      notify('Cliquez sur la carte pour placer l’image.');
    });
  } else {
    tool = tool === index ? null : index;
    if (kind === 'marker' && tool !== null) placement = {kind:'marker',name:index === 4 ? 'Point de repère' : label,size:42};
  }
  renderToolOptions();
  update();
}
function renderToolOptions() {
  const container = $('tool-options');
  container.replaceChildren();
  if (tool !== 0) return;
  const row = document.createElement('span');
  row.className = 'options-row';
  for (const [value,label,symbol] of drawingStyles) {
    const control = button(label,symbol,() => {drawStyle=value;renderToolOptions();});
    active(control,drawStyle === value);
    row.append(control);
  }
  const swatches = document.createElement('span');
  swatches.className = 'swatches';
  for (const value of stockColors) {
    const control = button(value,'',() => {color=value;renderToolOptions();});
    control.style.backgroundColor = value;
    control.classList.toggle('selected',color === value);
    swatches.append(control);
  }
  swatches.append(input('color',color,control => {color=control.value;renderToolOptions();},{id:'color-picker',title:'Couleur personnalisée'}));
  container.append(field('Type',row),field('Couleur',swatches),
    field('Opacité',input('range',opacity,control => {opacity=+control.value;},{min:.05,max:1,step:.05})),
    field('Épaisseur',input('range',thickness,control => {thickness=+control.value;},{min:4,max:32})));
}

function startPointer(event) {
  if (![0,1,2].includes(event.button) || $("dialog").open) return;
  stopPlayback();
  hideAgentSpells();
  canvas.focus();
  const point = board.point(event.clientX,event.clientY);
  if (event.button !== 0 || event.altKey) {
    gesture = {type:'pan',x:event.clientX,y:event.clientY};
  } else if (placement) {
    const pending = placement;
    placement = null;
    addObject(pending,point);
    if (pending.kind === 'marker' && tool !== null) placement = pending;
    return;
  } else if (tool === 2) {
    const fieldInput = input('text','',() => {},{maxLength:160,placeholder:'Note tactique'});
    const add = () => {
      const text = fieldInput.value.trim();
      if (!text) return;
      addObject({kind:'note',name:text,size:23},point);
      $('dialog').close();
    };
    dialog('Ajouter une note',[field('Texte',fieldInput),button('Ajouter','Ajouter',add)]);
    fieldInput.addEventListener('keydown',event => {if (event.key === 'Enter') {event.preventDefault();add();}});
    fieldInput.focus();
    return;
  } else if (tool === 0) {
    if (objects().length >= 250) return notify('Cette étape a atteint sa limite de 250 éléments.');
    const before = clone(strategy);
    const item = baseItem({kind:'drawing',name:'Dessin',style:drawStyle,points:[point,point],opacity,size:thickness},point);
    objects().push(item);
    selected = null;
    gesture = {type:'draw',before,item};
  } else {
    const item = board.hit(objects(),point);
    selected = item?.id ?? null;
    if (tool === 1) {
      removeSelected();
      return;
    }
    if (item) {
      const rotate = event.shiftKey && ['ability','agent','marker'].includes(item.kind);
      gesture = {type:rotate ? 'rotate' : 'move',before:clone(strategy),item,point};
      canvas.classList.add('moving');
    }
    renderInspector();
  }
  if (gesture) canvas.setPointerCapture(event.pointerId);
  board.render();
}
function movePointer(event) {
  const point = board.point(event.clientX,event.clientY);
  if (!gesture) {
    canvas.classList.toggle('draggable',!placement && tool === null && Boolean(board.hit(objects(),point)));
    return;
  }
  if (gesture.type === 'pan') {
    board.pan(event.clientX-gesture.x,event.clientY-gesture.y);
    gesture.x = event.clientX;gesture.y = event.clientY;
  } else if (gesture.type === 'draw') {
    const points = gesture.item.points;
    if (gesture.item.style === 'free' && points.length < 1500) points.push(point);
    else points[points.length-1] = point;
    gesture.changed = true;
  } else if (gesture.type === 'rotate') {
    const [x,y] = gesture.item.position;
    const angle = Math.atan2(point[1]-y,point[0]-x)*180/Math.PI;
    gesture.item.angle = Math.round(angle);
    gesture.changed = true;
  } else {
    const dx = point[0]-gesture.point[0], dy = point[1]-gesture.point[1];
    if (!dx && !dy) return;
    const item = gesture.item;
    item.position = [item.position[0]+dx,item.position[1]+dy];
    if (item.points) item.points = item.points.map(([x,y]) => [x+dx,y+dy]);
    gesture.point = point;
    gesture.changed = true;
    const trash = $('trash').getBoundingClientRect();
    const over = event.clientX >= trash.left && event.clientX <= trash.right && event.clientY >= trash.top && event.clientY <= trash.bottom;
    $('trash').classList.toggle('over',over);
  }
  board.render();
}
function endPointer(event) {
  if (!gesture) return;
  const current = gesture;
  gesture = null;
  canvas.classList.remove('moving');
  const overTrash = $('trash').classList.contains('over');
  $('trash').classList.remove('over');
  if (current.type === 'pan') return;
  if (event.type === 'pointercancel' || (current.type === 'draw' && !current.changed)) {
    strategy = current.before;update();return;
  }
  if (overTrash && current.type === 'move') {
    strategy.steps[step].objects = objects().filter(item => item.id !== current.item.id);
    selected = null;
  }
  if (current.changed) checkpoint(current.before);
}

const totalTime = track => track.at(-1).start+track.at(-1).duration;
const formatTime = seconds => Math.floor(seconds/60)+':'+String(Math.floor(seconds)%60).padStart(2,'0');
function renderTimeline(track) {
  $('time').textContent = formatTime(strategy.steps[step].seconds);
  $('audio-label').textContent = strategy.audio?.name || '← Ajoutez de l’audio (facultatif)';
  $('audio-remove').hidden = !strategy.audio;
  $('mute').innerHTML = icon(muted ? 'mute' : 'volume');
  $('track').replaceChildren(...track.map(entry => {
    const control = button('Étape '+(entry.index+1),String(entry.index+1),() => selectStep(entry.index));
    control.style.flexGrow = entry.duration;
    active(control,entry.index === step);
    return control;
  }));
  $('timeline-steps').replaceChildren(textNode('span','Étapes de la séquence'),...Array.from({length:stepCount},(_,index) => {
    const control = button('Étape '+(index+1),String(index+1),() => {
      if (!strategy.steps[index].seconds) commit(() => {strategy.steps[index].seconds = 2;});
      selectStep(index);
    });
    control.classList.add('accent');
    active(control,index === step);
    return control;
  }));
}
function setTimeline(open) {
  $('timeline').hidden = !open;
  active($('timeline-toggle'),open);
}
function showFrame(time,track) {
  preview = frameAt(strategy.steps,track,time);
  $('scrub').value = time;
  [...$('steps').children].forEach((element,i) => active(element,i === preview.index));
  board.render();
}
function stopPlayback(restore = false) {
  if (playback) cancelAnimationFrame(playback.frame);
  playback = null;
  audioPlayer.pause();
  const last = preview;
  preview = null;
  $('play').innerHTML = icon('play');
  $('play').title = 'Lire la séquence';
  $('play').setAttribute('aria-label',$('play').title);
  if (restore && last) selectStep(last.index);
}
function togglePlayback() {
  if (playback) return stopPlayback(true);
  const track = playbackTrack(strategy.steps);
  const start = +$('scrub').value;
  const duration = totalTime(track);
  const offset = start >= duration ? 0 : start;
  playback = {start:performance.now()-offset*1000,time:offset,frame:0};
  $('play').innerHTML = icon('pause');
  $('play').title = 'Mettre en pause';
  $('play').setAttribute('aria-label',$('play').title);
  $('inspector').replaceChildren();
  if (strategy.audio) {
    if (audioPlayer.src !== strategy.audio.src) audioPlayer.src = strategy.audio.src;
    audioPlayer.currentTime = offset;
    audioPlayer.muted = muted;
    audioPlayer.play().catch(() => {});
  }
  const tick = now => {
    if (!playback) return;
    playback.time = limit((now-playback.start)/1000,0,duration);
    showFrame(playback.time,track);
    if (playback.time >= duration) stopPlayback(true);
    else playback.frame = requestAnimationFrame(tick);
  };
  playback.frame = requestAnimationFrame(tick);
}
function upload(accept,handle) {
  const control = $('upload');
  control.accept = accept;
  control.value = '';
  control.onchange = async () => {
    try {if (control.files[0]) await handle(control.files[0]);}
    catch (error) {notify(error.message);}
  };
  control.click();
}
async function mediaFile(file,type) {
  const formats = type === 'image'
    ? /^image\/(png|jpeg|webp|gif)$/
    : /^audio\/(webm|mpeg|mp4|ogg|wav|x-wav|aac|flac)(;codecs=[a-z0-9.-]+)?$/i;
  if (!formats.test(file.type)) throw new Error('Ce format de fichier ne peut pas être utilisé.');
  if (file.size > 1_100_000) throw new Error('Le fichier doit faire moins de 1,1 Mo.');
  return new Promise((resolve,reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Lecture impossible.'));
    reader.readAsDataURL(file);
  });
}
async function recordAudio() {
  if (recording) {
    if (recording.state === 'recording') recording.stop();
    return;
  }
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder !== 'function') return notify('L’enregistrement exige un navigateur compatible et HTTPS.');
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({audio:true});
    const mimeType = ['audio/webm;codecs=opus','audio/mp4','audio/ogg;codecs=opus'].find(type => MediaRecorder.isTypeSupported(type));
    recording = new MediaRecorder(stream,mimeType ? {mimeType,audioBitsPerSecond:32000} : undefined);
    const chunks = [];
    const timeout = setTimeout(() => {if (recording?.state === 'recording') recording.stop();},120000);
    recording.ondataavailable = event => chunks.push(event.data);
    recording.onstop = async () => {
      clearTimeout(timeout);
      const file = new Blob(chunks,{type:recording.mimeType});
      stream.getTracks().forEach(track => track.stop());
      recording = null;
      $('record').textContent = '🔴';
      try {
        const src = await mediaFile(file,'audio');
        commit(() => {strategy.audio = {name:'Enregistrement audio',src};});
      } catch (error) {notify(error.message);}
    };
    recording.start();
    $('record').textContent = '■';
  } catch {
    stream?.getTracks().forEach(track => track.stop());
    recording = null;
    notify('Impossible d’accéder au microphone.');
  }
}
function download(blob,name) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url),4000);
}
const fileName = () => strategy.title.replace(/[^\p{L}\p{N}-]+/gu,'-').slice(0,70) || 'strategie';
async function copyText(value) {
  try {await navigator.clipboard.writeText(value);notify('Lien copié.');}
  catch {dialog('Lien de stratégie',[field('Copiez le lien',input('text',value,() => {},{readOnly:true}))]);}
}
async function share() {
  try {await copyText(await rooms.share(strategy));}
  catch {
    const bytes = new TextEncoder().encode(JSON.stringify(strategy));
    if (bytes.length > 50_000) return notify('Le salon est indisponible et la stratégie est trop grande pour un lien. Exportez le fichier JSON.');
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    const url = new URL(location.href);
    url.searchParams.delete('salon');
    url.hash = 'strat='+btoa(binary).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
    await copyText(url.href);
  }
}
function capture() {
  const output = document.createElement('canvas');
  output.width = output.height = 1100;
  board.exportFrame(output,scene(preview));
  output.toBlob(blob => {if (blob) download(blob,fileName()+'.png');});
}
async function video() {
  if (exporting) return;
  if (!canvas.captureStream || typeof MediaRecorder !== 'function') return notify('Ce navigateur ne permet pas l’export vidéo.');
  const track = playbackTrack(strategy.steps);
  const snapshot = clone(strategy);
  const duration = totalTime(track);
  const name = fileName();
  const {map,side,showLabels} = scene();
  if (duration > 300) return notify('L’export vidéo est limité à cinq minutes.');
  const output = document.createElement('canvas');
  output.width = output.height = 900;
  const stream = output.captureStream(30);
  const mimeType = ['video/webm;codecs=vp9','video/webm;codecs=vp8','video/mp4'].find(type => MediaRecorder.isTypeSupported(type));
  let audioContext;
  let audioSource;
  exporting = true;
  $('video').disabled = true;
  try {
    if (snapshot.audio && !muted) {
      audioContext = new AudioContext();
      await audioContext.resume();
      const destination = audioContext.createMediaStreamDestination();
      const buffer = await fetch(snapshot.audio.src).then(response => response.arrayBuffer());
      audioSource = audioContext.createBufferSource();
      audioSource.buffer = await audioContext.decodeAudioData(buffer);
      audioSource.connect(destination);
      destination.stream.getAudioTracks().forEach(track => stream.addTrack(track));
    }
    const recorder = new MediaRecorder(stream,mimeType ? {mimeType} : undefined);
    const chunks = [];
    const completed = new Promise((resolve,reject) => {
      recorder.ondataavailable = event => chunks.push(event.data);
      recorder.onstop = resolve;
      recorder.onerror = () => reject(new Error('L’export vidéo a échoué.'));
    });
    notify('Export vidéo en cours…');
    recorder.start();
    audioSource?.start();
    const start = performance.now();
    const tick = now => {
      if (recorder.state !== 'recording') return;
      const elapsed = (now-start)/1000;
      const frame = frameAt(snapshot.steps,track,Math.min(elapsed,duration));
      board.exportFrame(output,{map,side,showLabels,objects:frame.objects,selected:null});
      if (elapsed < duration) requestAnimationFrame(tick);
      else recorder.stop();
    };
    requestAnimationFrame(tick);
    await completed;
    const type = recorder.mimeType;
    download(new Blob(chunks,{type}),name+(type.startsWith('video/mp4') ? '.mp4' : '.webm'));
  } catch (error) {notify(error.message);}
  finally {
    stream.getTracks().forEach(track => track.stop());
    audioContext?.close();
    $('video').disabled = false;
    exporting = false;
  }
}

function saveDialog() {
  const actions = [
    field('Nom',input('text',strategy.title,control => commit(() => {strategy.title=control.value.trim()||'Nouvelle stratégie';}),{maxLength:100})),
    button('Exporter le fichier JSON','Exporter JSON',() => download(new Blob([JSON.stringify(strategy,null,2)],{type:'application/json'}),fileName()+'.json')),
    button('Importer un fichier JSON','Importer JSON',() => upload('.json,application/json',async file => {
      if (file.size > 5_000_000) throw new Error('Ce fichier dépasse 5 Mo.');
      const next = loadStrategy(JSON.parse(await file.text()));
      rooms.detach();
      commit(() => {strategy=next;selected=null;step=0;});
      $('dialog').close();
    })),
    button('Nouvelle stratégie','Nouvelle stratégie',() => {
      if (!confirm('Ouvrir une nouvelle stratégie ?')) return;
      rooms.detach();
      commit(() => {strategy=newStrategy();selected=null;step=0;});
      $('dialog').close();
    })
  ];
  if (rooms.joined()) actions.push(button('Quitter le salon','Quitter le salon',() => {rooms.detach();$('dialog').close();notify('Votre copie locale reste disponible.');}));
  dialog('Sauvegarder la stratégie',actions);
}
function settingsDialog() {
  const checkbox = input('checkbox','',control => commit(() => {strategy.showLabels=control.checked;}),{checked:strategy.showLabels});
  dialog('Paramètres de la carte',[
    field('Noms des zones ',checkbox),
    button('Réinitialiser le zoom','Réinitialiser le zoom',() => {board.reset();$('dialog').close();}),
    button('Annuler la modification','Annuler la modification',() => {historyMove(undoStack,redoStack);$('dialog').close();}),
    button('Rétablir la modification','Rétablir la modification',() => {historyMove(redoStack,undoStack);$('dialog').close();}),
    textNode('p','Molette pour zoomer. Clic droit ou Alt + glisser pour déplacer la carte.')
  ]);
}
function keyboard(event) {
  if (event.target.closest('input,textarea,select') || $('dialog').open) return;
  const key = event.key.toLowerCase();
  const mod = event.ctrlKey || event.metaKey;
  if (mod && key === 'z') {event.preventDefault();if (event.shiftKey) historyMove(redoStack,undoStack);else historyMove(undoStack,redoStack);}
  else if (mod && key === 'y') {event.preventDefault();historyMove(redoStack,undoStack);}
  else if (mod && key === 'c' && chosen()) {event.preventDefault();clipboard=clone(chosen());}
  else if (mod && key === 'v' && clipboard) {
    event.preventDefault();
    const {id,position,...props} = clone(clipboard);
    if (props.points) props.points = props.points.map(([x,y]) => [x+22,y+22]);
    addObject(props,position.map(value => value+22));
  } else if (!mod && ['delete','backspace'].includes(key) && chosen()) {event.preventDefault();removeSelected();}
  else if (!mod && key === 'q') chooseTool(0);
  else if (!mod && key === 'e') chooseTool(1);
  else if (!mod && /^[0-9]$/.test(key)) selectStep(key === '0' ? 9 : +key-1);
  else if (!mod && key === ' ' && !event.target.closest('button')) {event.preventDefault();togglePlayback();}
  else if (!mod && key === 'escape') {
    hideAgentSpells();
    placement = tool = selected = null;
    renderToolOptions();
    update();
  }
}

mountButtons();
$('map-button').onclick = () => toggleMaps();
$('side').onclick = () => commit(() => {strategy.side = strategy.side === 'attack' ? 'defense' : 'attack';});
$('clear').onclick = () => clear('all');
$('clear-step').onclick = () => clear('step');
$('play').onclick = togglePlayback;
$('timeline-toggle').onclick = () => setTimeline($('timeline').hidden);
$('timeline-close').onclick = () => setTimeline(false);
$('settings').onclick = settingsDialog;
$('save').onclick = saveDialog;
$('capture').onclick = capture;
$('video').onclick = video;
$('share').onclick = share;
$('trash').onclick = removeSelected;
$('team').onclick = () => {ally = !ally;if (placement) placement.enemy = !ally;renderPalette();renderInspector();};
$('longer').onclick = () => commit(() => {strategy.steps[step].seconds = Math.min(600,strategy.steps[step].seconds+1);});
$('shorter').onclick = () => commit(() => {strategy.steps[step].seconds = Math.max(0,strategy.steps[step].seconds-1);});
$('mute').onclick = () => {muted=!muted;audioPlayer.muted=muted;renderTimeline(playbackTrack(strategy.steps));};
$('record').onclick = recordAudio;
$('audio-remove').onclick = () => commit(() => {strategy.audio=null;});
$('audio-upload').onclick = () => upload('audio/*',async file => {
  const src = await mediaFile(file,'audio');
  commit(() => {strategy.audio={name:file.name.slice(0,100),src};});
});
$('scrub').addEventListener('input',event => {stopPlayback();showFrame(+event.target.value,playbackTrack(strategy.steps));});
document.querySelectorAll('.filters button[data-filter]').forEach(element => element.onclick = () => {filter=element.dataset.filter;renderPalette();});
$('palette').addEventListener('wheel',event => {
  if (event.deltaY && !event.deltaX) {event.preventDefault();$('palette').scrollLeft += event.deltaY;}
},{passive:false});
canvas.addEventListener('pointerdown',startPointer);
canvas.addEventListener('pointermove',movePointer);
canvas.addEventListener('pointerup',endPointer);
canvas.addEventListener('pointercancel',endPointer);
canvas.addEventListener('contextmenu',event => event.preventDefault());
canvas.addEventListener('wheel',event => {event.preventDefault();board.zoom(event.deltaY,event.clientX,event.clientY);},{passive:false});
canvas.addEventListener('dragover',event => {
  if (!dragged) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'copy';
  showDropPreview(dragged,board.point(event.clientX,event.clientY));
});
canvas.addEventListener('dragleave',clearDropPreview);
canvas.addEventListener('drop',event => {
  if (!dragged) return;
  event.preventDefault();
  const item = dragged;
  finishPaletteDrag();
  tool = null;
  placement = null;
  renderToolOptions();
  addObject(item,board.point(event.clientX,event.clientY));
});
$('agent-spells').addEventListener('pointerenter',() => clearTimeout(spellCloseTimer));
$('agent-spells').addEventListener('pointerleave',scheduleSpellClose);
$('agent-spells').addEventListener('focusout',scheduleSpellClose);
$('palette').addEventListener('scroll',positionAgentSpells);
window.addEventListener('resize',positionAgentSpells);
window.addEventListener('keydown',keyboard);
const initialRoom = new URL(location.href).searchParams.get('salon');
if (initialRoom && /^[a-z0-9_-]{12}$/i.test(initialRoom)) rooms.connect(initialRoom).catch(error => notify(error.message));
update();
