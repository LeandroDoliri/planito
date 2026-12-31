import '@fontsource/barlow/latin-400.css';
import '@fontsource/barlow/latin-500.css';
import '@fontsource/barlow/latin-600.css';
import './ui/style.css';
import { FREE_BOX, PRESETS } from './model/furniture';
import { parsePlan } from './model/plan-file';
import { type Point, emptyPlan } from './model/types';
import { formatCm, formatMeters } from './model/units';
import { App, type Selection, type Tool } from './ui/app';
import { drawCanvas } from './ui/canvas';
import { button, h, s } from './ui/dom';
import { Panel } from './ui/panel';
import { STORAGE_KEY, downloadPlan, loadPlan } from './ui/storage';
import { toScreen } from './ui/view';

const MAX_FILE_BYTES = 5_000_000;

const stored = loadPlan();
const app = new App(stored.plan);

/* ---------- Estructura ---------- */

const TOOLS: { tool: Tool; label: string; key: string; icon: string }[] = [
  { tool: 'select', label: 'Seleccionar', key: 'S', icon: 'M5 3l13 8-6 1.5L9 18z' },
  { tool: 'wall', label: 'Pared', key: 'P', icon: 'M3 18V4h16v4H7v10z' },
  { tool: 'door', label: 'Puerta', key: 'U', icon: 'M4 18V4a14 14 0 0 1 14 14zM2 18h18' },
  { tool: 'window', label: 'Ventana', key: 'V', icon: 'M2 7h18v8H2zM2 11h18' },
];

const toolButtons = TOOLS.map(({ tool, label, key, icon }) => {
  const node = button('', () => app.setTool(tool), { class: 'tool', title: `${label} (tecla ${key})` });
  node.append(s('svg', { viewBox: '0 0 22 22', 'aria-hidden': 'true' }, s('path', { d: icon })), h('span', {}, label));
  return { tool, node };
});

const undoButton = button('Deshacer', () => app.undo(), { title: 'Ctrl + Z' });
const redoButton = button('Rehacer', () => app.redo(), { title: 'Ctrl + Y' });
const savedNote = h('span', { class: 'saved' });
const fileInput = h('input', { type: 'file', accept: '.json,application/json', hidden: true, 'aria-label': 'Archivo de plano' });

const canvas = s('svg', { class: 'canvas', role: 'application', 'aria-label': 'Plano visto desde arriba' });
const tapeInput = h('input', { type: 'text', autocomplete: 'off', inputmode: 'decimal', 'aria-label': 'Medida exacta' });
const confirmButton = button('✓', () => {
  app.confirmWall();
  // Cierra el teclado en pantalla para que se vea dónde seguir.
  tapeInput.blur();
}, { class: 'confirm', 'aria-label': 'Confirmar medida' });
const tape = h('div', { class: 'tape-input' }, tapeInput, confirmButton);
const finishButton = button('Terminar', () => app.finishChain(), { class: 'finish' });
const hint = h('p', { class: 'hint', role: 'status' });
const stage = h(
  'main',
  { class: 'stage' },
  canvas,
  tape,
  hint,
  h(
    'div',
    { class: 'zoom' },
    finishButton,
    button('−', () => app.zoom(1 / 1.25), { 'aria-label': 'Alejar', title: 'Alejar' }),
    button('+', () => app.zoom(1.25), { 'aria-label': 'Acercar', title: 'Acercar' }),
    button('Ver todo', () => app.fit()),
  ),
);
const aside = h('aside', { class: 'panel', 'aria-label': 'Propiedades' });
const panel = new Panel(aside, app);

document.querySelector('#app')!.append(
  h(
    'header',
    {},
    h('h1', {}, 'Planito'),
    undoButton,
    redoButton,
    savedNote,
    button('Plano nuevo', () => {
      app.replace(emptyPlan());
      app.notify('Empezaste un plano nuevo. Con Deshacer volvés al anterior.');
    }),
    button('Importar', () => fileInput.click()),
    button('Exportar', () => app.notify(`Se descargó ${downloadPlan(app.history.present)}`)),
    fileInput,
  ),
  h(
    'nav',
    { 'aria-label': 'Herramientas' },
    h('div', { class: 'tools' }, ...toolButtons.map(({ node }) => node)),
    h('h2', {}, 'Muebles'),
    h(
      'ul',
      { class: 'presets' },
      ...[FREE_BOX, ...PRESETS].map((preset) => {
        const add = button('', () => app.addFurniture(preset), { title: `Agregar ${preset.name.toLowerCase()}` });
        add.append(
          h('span', {}, preset === FREE_BOX ? 'Caja a medida' : preset.name),
          h('span', { class: 'number' }, `${formatCm(preset.width)} × ${formatCm(preset.depth)}`),
        );
        return h('li', {}, add);
      }),
    ),
  ),
  stage,
  aside,
);

/* ---------- Dibujo ---------- */

function hintText(): { text: string; tone: 'info' | 'error' } {
  if (app.message) return app.message;
  const info = (text: string) => ({ text, tone: 'info' as const });
  if (app.tool === 'wall') {
    const pending = app.pendingWall();
    if (pending?.error) return { text: pending.error, tone: 'error' };
    if (app.touch) {
      if (pending) return info('Tocá la cinta para escribir la medida exacta y confirmá con ✓.');
      if (app.chain) return info('Tocá hacia dónde va la pared.');
      return info('Tocá donde empieza la pared.');
    }
    if (app.chain) return info('Apuntá con el mouse, escribí la medida y apretá Enter. O hacé clic. Escape para terminar.');
    if (pending?.snap.face) return info('Hacé clic para empezar acá, o escribí la distancia exacta a la esquina y apretá Enter.');
    return info(app.isEmpty ? 'Hacé clic donde quieras empezar la primera pared.' : 'Hacé clic donde empieza la pared. Escape para salir.');
  }
  if (app.tool === 'door' || app.tool === 'window') {
    const error = app.pendingOpening()?.error;
    return error ? { text: error, tone: 'error' } : info(`${app.touch ? 'Tocá' : 'Hacé clic sobre'} la pared donde va la ${app.tool === 'door' ? 'puerta' : 'ventana'}.`);
  }
  if (app.touch) return info('Arrastrá para mover. Arrastrá el fondo para desplazarte.');
  return info('Arrastrá para mover. Arrastrá el fondo para desplazarte y usá la rueda para acercar.');
}

function renderTape(): void {
  const pending = app.pendingWall();
  // Aparece cuando escribir sirve de algo: con un trazo empezado o apoyado sobre una pared.
  const visible = pending !== null && !app.isPanning && (app.chain !== null || pending.snap.face !== undefined || app.typed !== '');
  tape.classList.toggle('visible', visible);
  if (!pending || !visible) return;
  if (tapeInput.value !== app.typed) tapeInput.value = app.typed;
  let live = pending.length;
  if (live === null && pending.snap.face) {
    const { a, b } = pending.snap.face;
    live = Math.min(...[a, b].map((p) => Math.hypot(p.x - pending.snap.point.x, p.y - pending.snap.point.y)));
  }
  tapeInput.placeholder = formatMeters(live ?? 0);
  tape.classList.toggle('error', pending.error !== null);
  const at = toScreen(app.view, app.cursor!);
  const x = Math.max(8, Math.min(app.size.width - tape.offsetWidth - 16, at.x + 20));
  const y = Math.max(8, Math.min(app.size.height - 90, at.y + 20));
  tape.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
}

function render(): void {
  drawCanvas(canvas, app);
  stage.classList.toggle('touch', app.touch);
  finishButton.hidden = !app.touch || !app.chain;
  canvas.dataset.tool = app.isPanning ? 'pan' : app.tool;
  for (const { tool, node } of toolButtons) node.setAttribute('aria-pressed', String(tool === app.tool));
  undoButton.disabled = app.history.past.length === 0 && !app.chain;
  redoButton.disabled = app.history.future.length === 0;
  savedNote.textContent = app.saved ? 'Guardado en este navegador' : 'No se pudo guardar: exportá el plano para no perderlo';
  savedNote.classList.toggle('error', !app.saved);
  const { text, tone } = hintText();
  if (hint.textContent !== text) hint.textContent = text;
  hint.classList.toggle('error', tone === 'error');
  renderTape();
  panel.render();
}

let queued = false;
app.onChange = () => {
  if (queued) return;
  queued = true;
  // No se usa requestAnimationFrame porque se detiene con la pestaña oculta.
  queueMicrotask(() => {
    queued = false;
    render();
  });
};

let fitted = false;
new ResizeObserver(() => {
  const { width, height } = stage.getBoundingClientRect();
  if (width === 0 || height === 0) return;
  app.size = { width, height };
  if (!fitted) app.fit();
  fitted = true;
  app.onChange();
}).observe(stage);

/* ---------- Mouse ---------- */

const positionOf = (event: MouseEvent): Point => {
  const box = canvas.getBoundingClientRect();
  return { x: event.clientX - box.left, y: event.clientY - box.top };
};

let spaceHeld = false;

canvas.addEventListener('pointerdown', (event) => {
  if (!event.isPrimary) return;
  event.preventDefault();
  // Si había un campo a medio editar, primero se confirma.
  if (document.activeElement instanceof HTMLElement && aside.contains(document.activeElement)) document.activeElement.blur();
  app.touch = event.pointerType === 'touch';
  // Con el dedo no se enfoca sola: abriría el teclado en pantalla en cada toque.
  if (app.touch) tapeInput.blur();
  else if (app.tool === 'wall') tapeInput.focus();
  canvas.setPointerCapture(event.pointerId);
  const node = (event.target as Element).closest<SVGElement>('[data-id]');
  const target = node ? ({ type: node.dataset.type, id: node.dataset.id } as Selection) : null;
  app.pointerDown(positionOf(event), target, event.button !== 0 || spaceHeld);
});
canvas.addEventListener('pointermove', (event) => event.isPrimary && app.pointerMove(positionOf(event)));
canvas.addEventListener('pointerup', (event) => event.isPrimary && app.pointerUp());
canvas.addEventListener('pointercancel', () => {
  app.cancelDrag();
  app.onChange();
});
// Al volver al plano con la herramienta Pared, lo que se escriba tiene que ir a la cinta.
canvas.addEventListener('pointerenter', (event) => event.pointerType !== 'touch' && app.tool === 'wall' && tapeInput.focus({ preventScroll: true }));
canvas.addEventListener('pointerleave', () => app.pointerLeave());
canvas.addEventListener('contextmenu', (event) => event.preventDefault());
canvas.addEventListener(
  'wheel',
  (event) => {
    event.preventDefault();
    const pixels = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? event.deltaY * 33 : event.deltaY;
    app.zoom(Math.exp(-Math.max(-240, Math.min(240, pixels)) * 0.0018), positionOf(event));
  },
  { passive: false },
);

/* ---------- Teclado ---------- */

tapeInput.addEventListener('input', () => app.setTyped(tapeInput.value));

const ARROWS: Record<string, Point> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
};

window.addEventListener('keydown', (event) => {
  const { target, key } = event;
  const inField = target !== tapeInput && target instanceof Element && target.matches('input, select');
  if (inField) return;
  const onButton = target instanceof HTMLButtonElement;
  const letter = key.toLowerCase();
  const done = () => event.preventDefault();

  if (event.ctrlKey || event.metaKey) {
    if (letter === 'z') (done(), event.shiftKey ? app.redo() : app.undo());
    else if (letter === 'y') (done(), app.redo());
    else if (letter === 'd') (done(), app.duplicateSelection());
    return;
  }
  if (event.altKey) return;
  if (key === 'Escape') return done(), app.escape();
  if (key === 'Enter' && app.tool === 'wall' && !onButton) return done(), app.confirmWall();

  const arrow = ARROWS[key];
  if (arrow) {
    if (app.tool === 'wall' && app.chain) return done(), app.pointTo(arrow);
    const step = event.shiftKey ? 100 : 10;
    if (app.nudgeSelection(arrow.x * step, arrow.y * step)) done();
    return;
  }
  if (app.typed === '') {
    if (key === 'Delete' || key === 'Backspace') return done(), app.deleteSelection();
    const shortcut = TOOLS.find((t) => t.key.toLowerCase() === letter);
    if (shortcut) {
      done();
      app.setTool(shortcut.tool);
      if (shortcut.tool === 'wall') tapeInput.focus();
      return;
    }
    if (letter === 'r' && app.selection?.type === 'furniture') return done(), app.rotateSelection();
    if (key === ' ' && !onButton) return done(), void (spaceHeld = true);
  }
  // Con la herramienta Pared, los números van a la cinta aunque el foco esté en otro lado.
  if (app.tool === 'wall' && /^[\d.,]$/.test(key)) tapeInput.focus();
});
window.addEventListener('keyup', (event) => {
  if (event.key === ' ') spaceHeld = false;
});
window.addEventListener('blur', () => (spaceHeld = false));

/* ---------- Archivos y otras pestañas ---------- */

fileInput.addEventListener('change', async () => {
  const file = fileInput.files?.[0];
  fileInput.value = '';
  if (!file) return;
  if (file.size > MAX_FILE_BYTES) return app.notify('El archivo es demasiado grande para ser un plano', 'error');
  try {
    const parsed = parsePlan(await file.text());
    if (!parsed.ok) return app.notify(parsed.error, 'error');
    app.replace(parsed.plan);
    app.notify(`Se abrió ${file.name}. Con Deshacer volvés al plano anterior.`);
  } catch {
    app.notify('No se pudo leer el archivo', 'error');
  }
});

window.addEventListener('storage', (event) => {
  if (event.key !== STORAGE_KEY || event.newValue === null) return;
  const parsed = parsePlan(event.newValue);
  if (parsed.ok) app.syncFromOutside(parsed.plan);
});

app.touch = matchMedia('(pointer: coarse)').matches;
if (stored.damaged) app.notify('El plano guardado estaba dañado y no se pudo abrir. Empezás con uno vacío.', 'error');
render();
