import { furnitureError, normalizeAngle, updateFurniture } from '../model/furniture';
import { updateOpening } from '../model/openings';
import { labelOf, renameRoom } from '../model/rooms';
import { type Furniture, type Plan, LIMITS } from '../model/types';
import { formatArea, formatCm, formatMeters, parseLength } from '../model/units';
import { reshapeWall, setWallLength, wallLength } from '../model/walls';
import type { App } from './app';
import { button, h, s } from './dom';

let nextField = 0;

/**
 * Panel de propiedades. Se arma una vez por selección y después solo se refrescan los valores:
 * así no se pierde el foco al pasar de un campo a otro.
 */
export class Panel {
  private key = '';
  private refreshers: (() => void)[] = [];

  constructor(private readonly root: HTMLElement, private readonly app: App) {}

  render(): void {
    const { selection, tool } = this.app;
    const key = selection ? `${selection.type}:${selection.id}` : `tool:${tool}`;
    if (key !== this.key) {
      this.key = key;
      this.refreshers = [];
      this.root.replaceChildren(...this.build());
    }
    this.refreshers.forEach((refresh) => refresh());
  }

  private build(): HTMLElement[] {
    const { selection, tool } = this.app;
    if (selection?.type === 'wall') return this.wall(selection.id);
    if (selection?.type === 'opening') return this.opening(selection.id);
    if (selection?.type === 'furniture') return this.furniture(selection.id);
    if (selection?.type === 'room') return this.room(selection.id);
    return tool === 'wall' ? this.newWalls() : this.summary();
  }

  /* ---------- Piezas ---------- */

  /** Campo que confirma al salir o con Enter. `save` devuelve el error a mostrar, si hay. */
  private field(label: string, read: () => string, save: (text: string) => string | null, unit?: string): HTMLElement {
    const id = `campo-${++nextField}`;
    const input = h('input', { id, type: 'text', autocomplete: 'off', inputmode: unit ? 'decimal' : undefined, maxlength: LIMITS.maxName, 'aria-describedby': `${id}-error` });
    const error = h('p', { class: 'field-error', id: `${id}-error`, role: 'alert' });
    const show = (message: string | null) => {
      error.textContent = message ?? '';
      input.toggleAttribute('aria-invalid', message !== null);
    };
    const confirm = () => {
      if (input.value === read()) return show(null);
      const problem = save(input.value);
      show(problem);
      if (!problem) input.value = read();
    };
    input.addEventListener('change', confirm);
    input.addEventListener('focus', () => input.select());
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        confirm();
        // Si quedó bien, se suelta el foco para que lo próximo que se escriba no pise el campo.
        if (input.hasAttribute('aria-invalid')) input.select();
        else input.blur();
      } else if (event.key === 'Escape') {
        input.value = read();
        show(null);
        input.blur();
      }
    });
    let last = '';
    this.refreshers.push(() => {
      const value = read();
      // Un valor sin cambios no pisa lo que se está escribiendo.
      if (value === last) return;
      last = value;
      input.value = value;
      show(null);
    });
    return h('div', { class: 'field' }, h('label', { for: id }, label), h('span', { class: 'field-box' }, input, ...(unit ? [h('span', { class: 'unit' }, unit)] : [])), error);
  }

  private lengthField(label: string, read: () => number, save: (mm: number) => string | null): HTMLElement {
    return this.field(label, () => formatCm(read()), (text) => {
      const parsed = parseLength(text);
      return parsed.ok ? save(parsed.mm) : parsed.error;
    }, 'cm');
  }

  private live(tag: 'p' | 'h2', read: () => string, cls = ''): HTMLElement {
    const node = h(tag, { class: cls });
    this.refreshers.push(() => (node.textContent = read()));
    return node;
  }

  private remove(label: string): HTMLButtonElement {
    return button(label, () => this.app.deleteSelection(), { class: 'danger' });
  }

  private find<T extends { id: string }>(list: (plan: Plan) => T[], id: string): () => T {
    let last = list(this.app.plan).find((item) => item.id === id)!;
    return () => (last = list(this.app.plan).find((item) => item.id === id) ?? last);
  }

  /* ---------- Paneles ---------- */

  private wall(id: string): HTMLElement[] {
    const { app } = this;
    const wall = this.find((p) => p.walls, id);
    let end: 'a' | 'b' | undefined;
    const names = app.endNames(id);
    const ends = h('select', { id: `extremo-${id}` }, h('option', { value: '' }, 'Automático'), h('option', { value: 'a' }, `Extremo ${names.a}`), h('option', { value: 'b' }, `Extremo ${names.b}`));
    ends.addEventListener('change', () => (end = ends.value === 'a' || ends.value === 'b' ? ends.value : undefined));
    return [
      h('h2', {}, 'Pared'),
      this.lengthField('Largo', () => (app.plan.walls.includes(wall()) ? wallLength(app.plan, wall()) : 0), (mm) => app.tryApply(setWallLength(app.plan, id, mm, end))),
      h('div', { class: 'field' }, h('label', { for: `extremo-${id}` }, 'Al cambiar el largo, correr'), ends),
      this.lengthField('Grosor', () => wall().thickness, (mm) => app.tryApply(reshapeWall(app.plan, id, { thickness: mm }))),
      button('Pasar el grosor al otro lado', () => {
        const problem = app.tryApply(reshapeWall(app.plan, id, { side: wall().side === 1 ? -1 : 1 }));
        if (problem) app.notify(problem, 'error');
      }),
      h('p', { class: 'note' }, 'El largo se mide sobre la cara marcada con la cinta amarilla, sin contar el grosor. Para mover la pared, arrastrala.'),
      this.remove('Borrar pared'),
    ];
  }

  private opening(id: string): HTMLElement[] {
    const { app } = this;
    const opening = this.find((p) => p.openings, id);
    const isDoor = opening().kind === 'door';
    const names = app.endNames(opening().wallId);
    const total = () => {
      const wall = app.plan.walls.find((w) => w.id === opening().wallId);
      return wall ? wallLength(app.plan, wall) : 0;
    };
    const change = (changes: Parameters<typeof updateOpening>[2]) => app.tryApply(updateOpening(app.plan, id, changes));
    const fromA = this.lengthField(`Distancia al extremo ${names.a}`, () => opening().offset, (mm) => change({ offset: mm }));
    const fromB = this.lengthField(`Distancia al extremo ${names.b}`, () => Math.max(0, total() - opening().offset - opening().width), (mm) => change({ offset: total() - opening().width - mm }));
    const firstIsA = names.a === 'izquierdo' || names.a === 'de arriba';
    return [
      h('h2', {}, isDoor ? 'Puerta' : 'Ventana'),
      this.lengthField('Ancho', () => opening().width, (mm) => change({ width: mm })),
      ...(firstIsA ? [fromA, fromB] : [fromB, fromA]),
      ...(isDoor
        ? [
            button('Cambiar la bisagra de lado', () => change({ hinge: opening().hinge === 'a' ? 'b' : 'a' })),
            button('Abrir hacia el otro lado', () => change({ swing: opening().swing === 'in' ? 'out' : 'in' })),
          ]
        : []),
      h('p', { class: 'note' }, 'También podés arrastrarla a lo largo de la pared.'),
      this.remove(isDoor ? 'Borrar puerta' : 'Borrar ventana'),
    ];
  }

  private furniture(id: string): HTMLElement[] {
    const { app } = this;
    const item = this.find((p) => p.furniture, id);
    const change = (changes: Partial<Furniture>) => {
      const problem = furnitureError({ ...item(), ...changes });
      if (!problem) app.apply(updateFurniture(app.plan, id, changes));
      return problem;
    };
    return [
      h('h2', {}, 'Mueble'),
      this.field('Nombre', () => item().name, (text) => (text.trim() ? change({ name: text.trim() }) : 'Escribí un nombre')),
      this.lengthField('Ancho', () => item().width, (mm) => change({ width: mm })),
      this.lengthField('Profundidad', () => item().depth, (mm) => change({ depth: mm })),
      this.field('Giro', () => String(item().rotation).replace('.', ','), (text) => {
        const degrees = Number(text.trim().replace('°', '').replace(',', '.'));
        return text.trim() !== '' && Number.isFinite(degrees) ? change({ rotation: normalizeAngle(Math.round(degrees * 10) / 10) }) : 'Escribí los grados, por ejemplo 45';
      }, '°'),
      button('Girar 90°', () => app.rotateSelection(), { title: 'Tecla R' }),
      button('Duplicar', () => app.duplicateSelection(), { title: 'Ctrl + D' }),
      h('p', { class: 'note' }, 'Las cintas amarillas muestran el espacio libre hasta cada pared. En rojo: pisa una pared. Las flechas lo mueven de a 1 cm.'),
      this.remove('Borrar mueble'),
    ];
  }

  private room(id: string): HTMLElement[] {
    const { app } = this;
    const label = this.find((p) => p.labels, id);
    const room = () => app.layoutOf(app.plan).rooms.find((r) => labelOf(app.plan, r)?.id === id);
    return [
      h('h2', {}, 'Ambiente'),
      this.field('Nombre', () => label().name, (text) => {
        if (!text.trim()) return 'Escribí un nombre';
        app.apply(renameRoom(app.plan, id, text.trim()));
        return null;
      }),
      this.live('p', () => formatArea(room()?.area ?? 0), 'big-number'),
      h('p', { class: 'note' }, 'Superficie libre, sin contar las paredes.'),
    ];
  }

  private newWalls(): HTMLElement[] {
    const { app } = this;
    return [
      h('h2', {}, 'Paredes nuevas'),
      this.lengthField('Grosor', () => app.thickness, (mm) => {
        if (mm < LIMITS.minThickness || mm > LIMITS.maxThickness) return `Entre ${LIMITS.minThickness / 10} y ${LIMITS.maxThickness / 10} cm`;
        app.thickness = mm;
        app.onChange();
        return null;
      }),
      measureDiagram(),
      h('p', { class: 'note' }, 'Medí de pared a pared, por dentro. El grosor se suma hacia afuera, así los metros del ambiente son los reales.'),
      h('p', { class: 'note' }, 'Escribí 350 para centímetros o 3,5 m para metros. Las flechas del teclado eligen la dirección.'),
    ];
  }

  private summary(): HTMLElement[] {
    const { app } = this;
    const list = h('ul', { class: 'rooms' });
    let shown = '';
    this.refreshers.push(() => {
      const rows = app.layoutOf(app.plan).rooms.map((room) => ({ label: labelOf(app.plan, room), area: room.area }));
      const signature = JSON.stringify(rows);
      if (signature === shown) return;
      shown = signature;
      list.replaceChildren(
        ...rows.map(({ label, area }) => {
          const row = button('', () => label && app.select({ type: 'room', id: label.id }));
          row.append(h('span', {}, label?.name ?? 'Ambiente'), h('span', { class: 'number' }, formatArea(area)));
          return h('li', {}, row);
        }),
      );
    });
    return [
      h('h2', {}, 'Tu plano'),
      list,
      this.live('p', () => {
        const { rooms } = app.layoutOf(app.plan);
        if (rooms.length === 0) return 'Todavía no hay ambientes. Se detectan solos cuando las paredes cierran una vuelta.';
        return `Superficie libre total: ${formatArea(rooms.reduce((sum, room) => sum + room.area, 0))}`;
      }, 'total'),
      h('p', { class: 'note' }, 'Tocá una pared, puerta, ventana, mueble o ambiente para ver y cambiar sus medidas.'),
    ];
  }
}

/** Dibujito que explica qué mide el largo. */
function measureDiagram(): HTMLElement {
  const label = `Una habitación de ${formatMeters(3500)} medida por dentro`;
  return h(
    'div',
    { class: 'diagram' },
    s(
      'svg',
      { viewBox: '0 0 200 96', role: 'img', 'aria-label': label },
      s('path', { d: 'M20 96V14H180V96H168V26H32V96Z', class: 'walls' }),
      s('path', { d: 'M32 48H168M32 41V55M168 41V55', class: 'tape-line' }),
      s('rect', { x: 70, y: 37, width: 60, height: 22, rx: 2, class: 'tape-box' }),
      s('text', { x: 100, y: 48, class: 'tape-text' }, formatMeters(3500)),
    ),
  );
}
