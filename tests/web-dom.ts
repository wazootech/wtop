// Just enough of a browser to run the web view's script and read what it draws. No dependency: the page uses only a
// handful of DOM features, all of them on elements it creates itself.
type Child = FakeElement | string;

export class FakeElement {
  children: Child[] = [];
  dataset: Record<string, string> = {};
  listeners = new Map<string, ((event: object) => void)[]>();
  className = "";
  id = "";
  value = "";
  open = false;
  hidden = false;
  disabled = false;
  parent?: FakeElement;
  classList = { toggle: (name: string, on: boolean) => this.toggleClass(name, on) };

  constructor(readonly tag: string) {}

  get textContent(): string {
    return this.children.map((child) => (typeof child === "string" ? child : child.textContent)).join("");
  }
  set textContent(text: string) {
    this.children = [String(text)];
  }
  get firstElementChild() {
    return this.elements()[0];
  }
  private toggleClass(name: string, on: boolean) {
    const names = new Set(this.className.split(" ").filter(Boolean));
    if (on) names.add(name);
    else names.delete(name);
    this.className = [...names].join(" ");
  }
  append(...children: Child[]) {
    for (const child of children) if (typeof child !== "string") child.parent = this;
    this.children.push(...children);
  }
  replaceChildren(...children: Child[]) {
    this.children = [];
    this.append(...children);
  }
  addEventListener(type: string, listener: (event: object) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }
  dispatch(type: string) {
    for (const listener of this.listeners.get(type) ?? []) listener({ currentTarget: this, detail: 0 });
  }
  elements(): FakeElement[] {
    return this.children.filter((child): child is FakeElement => typeof child !== "string");
  }
  /** Every element below this one, in document order. */
  all(): FakeElement[] {
    return this.elements().flatMap((child) => [child, ...child.all()]);
  }
  contains = (node: unknown): boolean => node === this || this.all().includes(node as FakeElement);
  querySelector = () => undefined;
  focus = () => {};
}

/** Runs `script` against a fake page. Returns the page's elements and the stream the page opened. */
export function runPage(script: string) {
  const elements = new Map<string, FakeElement>();
  const byId = (id: string): FakeElement => {
    const found = elements.get(id) ?? new FakeElement("div");
    elements.set(id, found);
    return found;
  };
  const document = {
    title: "",
    activeElement: undefined,
    documentElement: { dataset: {} },
    getElementById: byId,
    querySelector: () => null, // the send token is absent, as without --send
    createElement: (tag: string) => new FakeElement(tag),
    addEventListener: () => {},
  };
  const stream: { onmessage?: (event: { data: string }) => void; onopen?: () => void } = {};
  const storage = {
    getItem: () => null,
    setItem: () => {},
  };
  const names = ["document", "window", "localStorage", "getSelection", "EventSource", "setInterval"];
  const run = new Function(...names, script);
  run(
    document,
    {},
    storage,
    () => ({ isCollapsed: true }),
    function EventSource() {
      return stream;
    },
    () => 0,
  );
  const send = (data: object) => stream.onmessage?.({ data: JSON.stringify(data) });
  return { document, byId, send };
}
