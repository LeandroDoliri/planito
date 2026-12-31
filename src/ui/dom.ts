type Attrs = Record<string, string | number | boolean | undefined>;
type Child = Node | string;

function fill<T extends Element>(node: T, attrs: Attrs, children: Child[]): T {
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined || value === false) continue;
    node.setAttribute(key, value === true ? '' : String(value));
  }
  // Los textos entran como nodos de texto: un nombre con HTML nunca se interpreta.
  node.append(...children);
  return node;
}

export const h = <K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: Child[]): HTMLElementTagNameMap[K] =>
  fill(document.createElement(tag), attrs, children);

export const s = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: Child[]): SVGElementTagNameMap[K] =>
  fill(document.createElementNS('http://www.w3.org/2000/svg', tag), attrs, children);

export function button(label: string, onClick: () => void, attrs: Attrs = {}): HTMLButtonElement {
  const node = h('button', { type: 'button', ...attrs }, label);
  node.addEventListener('click', onClick);
  return node;
}
