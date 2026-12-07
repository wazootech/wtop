// The terminal's output, with a resize event even where the system sends none, as can happen on Windows.

const POLL_MS = 500;

export interface Output {
  readonly isTTY: boolean;
  readonly columns: number;
  readonly rows: number;
  write(bytes: Uint8Array | string): boolean;
  on(event: "resize", listener: () => void): void;
  off(event: "resize", listener: () => void): void;
}

/** Reports a resize when the stream says so, or when its size changed since the last look. */
export function watchedOutput(stream: NodeJS.WriteStream = process.stdout): Output {
  const listeners = new Set<() => void>();
  const sizeOf = () => `${stream.columns}x${stream.rows}`;
  let last = sizeOf();
  let timer: ReturnType<typeof setInterval> | undefined;
  const check = () => {
    if (sizeOf() === last) return;
    last = sizeOf();
    for (const listener of listeners) listener();
  };
  return {
    isTTY: stream.isTTY === true,
    get columns() {
      return stream.columns || 80;
    },
    get rows() {
      return stream.rows || 24;
    },
    write: (bytes) => stream.write(bytes),
    on: (_event, listener) => {
      listeners.add(listener);
      if (timer) return;
      stream.on("resize", check);
      timer = setInterval(check, POLL_MS);
      timer.unref();
    },
    off: (_event, listener) => {
      listeners.delete(listener);
      if (listeners.size || !timer) return;
      stream.off("resize", check);
      clearInterval(timer);
      timer = undefined;
    },
  };
}
