// Warnings from the core. They go to stderr unless something that owns the screen takes them over.

let sink = (message: string) => console.error(message);

export const report = (message: string) => sink(message);

/** Sends warnings to `next` until the returned function is called. */
export function redirectDiagnostics(next: (message: string) => void): () => void {
  const previous = sink;
  sink = next;
  return () => {
    sink = previous;
  };
}
